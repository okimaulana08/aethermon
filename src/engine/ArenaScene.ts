import * as THREE from 'three/webgpu';
import { recommendedLimits } from 'three-avbd';
import { getMonsterSpecies } from '../data/monsters.db';
import type { ArenaTelemetry, BiomeConfig, ElementType, GraphicsQuality, SectorId } from '../types/arena';
import type { ForceFieldType, IPhysicsWorld, PhysicsStats } from '../types/physics';
import { AssetManager } from './AssetManager';
import { ARENA_CONSTANTS, BIOME_CONFIGS } from './biomes';
import { getSectorTowerObstacles } from './combat/arenaTowers';
import { CombatEngine } from './CombatEngine';
import { EnvironmentBuilder } from './EnvironmentBuilder';
import { FlightCameraController } from './FlightCameraController';
import { InputController } from './InputController';
import { MonsterEntity } from './MonsterEntity';
import { SpatialAudio } from './SpatialAudio';
import { AtmosphereController } from './vfx/AtmosphereController';
import { applyGraphicsQuality, createArenaPostProcessPipeline, updatePostProcessBundle, type PostProcessBundle } from './vfx/postProcessPipeline';
import { createLockOnReticle, SpellLightingRig } from './vfx/SpellLightingRig';
import { VfxParticleEngine } from './vfx/VfxParticleEngine';
import { WebGPUPhysics } from './WebGPUPhysics';

interface WebGPUNavigator extends Navigator {
  gpu?: {
    requestAdapter: (options?: { powerPreference?: 'high-performance' | 'low-power' }) => Promise<unknown | null>;
  };
}

export interface ArenaInitResult {
  ok: boolean;
  reason?: 'no-webgpu' | 'adapter-failed' | 'renderer-error';
  message?: string;
}

const EMPTY_PHYSICS_STATS: PhysicsStats = {
  backend: 'three-avbd', totalBlocks: 0, totalWelds: 0, brokenWelds: 0,
  activeForceFields: 0, rewinding: false, rewindProgress: 0, activeOrbs: 0, synchroEnergy: 0,
};

const FORCE_TO_SLOT: Record<ForceFieldType, number> = {
  RadialImpulse: 0, DirectionalBeam: 2, TunnelCleave: 1, TornadoLift: 3, VortexPull: 6,
};
const WARP_DEMO_CYCLE = ['MON_002', 'MON_003A', 'MON_004', 'MON_005', 'MON_012', 'MON_013A', 'MON_014', 'MON_015', 'MON_022', 'MON_023A', 'MON_024', 'MON_025'] as const;
const SECTOR_SANDBOX_ENEMY: Record<SectorId, string> = { SEC_01: 'MON_013A', SEC_02: 'MON_004', SEC_03: 'MON_024' };
const SHOCK_HEX: Record<ElementType, string> = { Fire: '#f97316', Thunder: '#38bdf8', Dark: '#c084fc' };

export class ArenaScene {
  public readonly input: InputController;
  public readonly audio: SpatialAudio;

  private readonly container: HTMLElement;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly assets = new AssetManager();
  private readonly environment = new EnvironmentBuilder(this.assets);
  private readonly particles = new VfxParticleEngine();
  private readonly spellLights = new SpellLightingRig();
  private readonly flight = new FlightCameraController();
  private readonly playerMonster: MonsterEntity;
  private readonly targetMonster: MonsterEntity;
  private readonly combat: CombatEngine;
  private readonly targetReticle: THREE.Group;
  private readonly shockRingMesh: THREE.Mesh;
  private readonly shockRingMat: THREE.MeshBasicNodeMaterial;
  private readonly tmpCamDir = new THREE.Vector3();

  private renderer: THREE.WebGPURenderer | null = null;
  private postFx: PostProcessBundle | null = null;
  private physics: IPhysicsWorld | null = null;
  private readonly atmosphere = new AtmosphereController();
  private hemiLight: THREE.HemisphereLight | null = null;
  private sunLight: THREE.DirectionalLight | null = null;

  private currentBiome: BiomeConfig = BIOME_CONFIGS.SEC_01;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private fpsSmoothed = 60;
  private shockPulseTime = -1;
  private forcefieldProximity = 0;
  private impactFovBoost = 0;
  private graphicsQuality: GraphicsQuality = 'high';
  private lastDevice: ArenaTelemetry['activeDevice'] = 'keyboard';
  private lastGamepadName: string | null = null;
  private renderPaused = false;
  private disposed = false;

  constructor(container: HTMLElement) {
    this.container = container;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(58, width / height, 0.25, 1400);
    this.camera.position.set(0, 17.5, 50);

    this.playerMonster = new MonsterEntity(getMonsterSpecies('MON_002'), this.assets);
    this.playerMonster.root.position.set(0, 10.0, 26);
    this.playerMonster.root.rotation.y = Math.PI;
    this.targetMonster = new MonsterEntity(getMonsterSpecies('MON_013A'), this.assets);
    this.targetMonster.root.position.set(0, 14.5, -22);

    this.targetReticle = createLockOnReticle();
    this.targetMonster.root.add(this.targetReticle);

    const shockGeo = new THREE.TorusGeometry(1.0, 0.12, 10, 48);
    shockGeo.rotateX(Math.PI / 2);
    this.shockRingMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color('#38bdf8').multiplyScalar(2.2),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shockRingMesh = new THREE.Mesh(shockGeo, this.shockRingMat);
    this.shockRingMesh.visible = false;

    this.input = new InputController(container);
    this.audio = new SpatialAudio();

    this.combat = new CombatEngine({
      player: this.playerMonster, enemy: this.targetMonster, physics: () => this.physics,
      environment: this.environment, audio: this.audio, particles: this.particles, spellLights: this.spellLights,
      onShockRing: (origin, element) => this.triggerShockRing(origin, element),
      onPlayerLunge: (impulse) => this.flight.velocity.add(impulse),
      onAtmosphere: (element, intensity, holdSec) => this.atmosphere.triggerTakeover(element, intensity, holdSec),
      onSkyFlash: (strength) => {
        this.atmosphere.pulseSkyFlash(strength);
        this.impactFovBoost = Math.max(this.impactFovBoost, Math.min(8.5, strength * 5.8));
        if (this.postFx) this.postFx.uImpactPulse.value = Math.max(this.postFx.uImpactPulse.value, Math.min(1.0, strength * 0.78));
      },
    });
  }

  public async init(initialSector: SectorId = 'SEC_01'): Promise<ArenaInitResult> {
    const gpuNavigator = typeof navigator !== 'undefined' ? (navigator as WebGPUNavigator) : null;
    if (!gpuNavigator?.gpu) return { ok: false, reason: 'no-webgpu', message: 'navigator.gpu is not available in this browser.' };

    try {
      const adapter = await gpuNavigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) return { ok: false, reason: 'adapter-failed', message: 'No compatible WebGPU hardware adapter was found.' };

      const limits = await recommendedLimits();
      const renderer = new THREE.WebGPURenderer({
        antialias: true,
        powerPreference: 'high-performance',
        forceWebGL: false,
        requiredLimits: limits,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.35));
      renderer.setSize(Math.max(1, this.container.clientWidth), Math.max(1, this.container.clientHeight));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      await renderer.init();

      const isWebGPU =
        'isWebGPUBackend' in renderer.backend &&
        Boolean((renderer.backend as THREE.WebGPUBackend).isWebGPUBackend);
      if (!isWebGPU) {
        renderer.dispose();
        return { ok: false, reason: 'adapter-failed', message: 'WebGPU backend failed to initialize.' };
      }

      this.renderer = renderer;
      Object.assign(renderer.domElement.style, { display: 'block', width: '100%', height: '100%' });
      this.container.appendChild(renderer.domElement);

      this.postFx = createArenaPostProcessPipeline(renderer, this.scene, this.camera);

      this.setupLighting();
      this.scene.add(this.environment.root, this.particles.root, this.spellLights.root, this.playerMonster.root, this.targetMonster.root, this.shockRingMesh, this.combat.root);
      this.physics = new WebGPUPhysics(renderer, {
        onChainExplosion: (origin, element) => {
          this.environment.triggerShockwave(origin, element, 24);
          this.particles.emitDemolitionDust(origin, element, 8);
          this.spellLights.flashImpact(origin, element, 52);
          this.audio.playShockwave(origin, element);
        },
        onOrbCollected: (pos, energy) => this.audio.playOrbPickup(pos, energy),
      }, this.particles);
      this.scene.add(this.physics.root);
      await this.setBiome(initialSector);
      window.addEventListener('resize', this.handleResize);
      this.container.addEventListener('pointerdown', this.handleFirstGesture, { passive: true });
      window.addEventListener('keydown', this.handleFirstGesture, { passive: true });
      this.lastFrameMs = performance.now();
      this.rafId = requestAnimationFrame(this.loop);
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: 'renderer-error', message: err instanceof Error ? err.message : String(err) };
    }
  }

  public async setBiome(sectorId: SectorId): Promise<void> {
    const biome = BIOME_CONFIGS[sectorId];
    this.currentBiome = biome;

    this.atmosphere.setBiome(this.scene, biome, this.hemiLight, this.sunLight);

    this.assets.releaseUnused(new Set([this.playerMonster.species.id, this.targetMonster.species.id]));
    if (this.renderer) this.spellLights.applyBiomeIbl(this.renderer, this.scene, biome);
    this.environment.build(biome);
    this.combat.setSector(sectorId);
    if (this.targetMonster.species.id !== SECTOR_SANDBOX_ENEMY[sectorId]) void this.targetMonster.loadSpecies(getMonsterSpecies(SECTOR_SANDBOX_ENEMY[sectorId]));
    if (this.physics) await this.physics.buildBiomeStructures(biome);
  }

  public toggleLockOn(): boolean {
    this.flight.setLockOn(!this.flight.lockOnEnabled);
    this.audio.playLockToggle(this.flight.lockOnEnabled);
    return this.flight.lockOnEnabled;
  }
  public cycleCameraPreset() { return this.flight.cycleCameraPreset(); }
  public toggleGraphicsQuality(): GraphicsQuality {
    this.graphicsQuality = this.graphicsQuality === 'high' ? 'ultra' : 'high';
    if (this.renderer) applyGraphicsQuality(this.renderer, this.sunLight, this.graphicsQuality);
    return this.graphicsQuality;
  }
  public triggerDashBurst(): void { this.input.pulseDashBurst(); }
  public cycleTimeOfDay() { return this.atmosphere.cycleTimeOfDay(); }
  public setOpponentSpecies(speciesId: string): void {
    void this.targetMonster.loadSpecies(getMonsterSpecies(speciesId)).then(() => this.combat.syncStatsFromMonsters(true));
  }

  public warpEvolvePlayer(speciesId?: string): void {
    let targetId = speciesId;
    if (!targetId) {
      const currIdx = WARP_DEMO_CYCLE.indexOf(
        this.playerMonster.species.id as (typeof WARP_DEMO_CYCLE)[number],
      );
      targetId = WARP_DEMO_CYCLE[(currIdx + 1) % WARP_DEMO_CYCLE.length];
    }
    const nextSpecies = getMonsterSpecies(targetId);
    this.playerMonster.warpEvolveTo(nextSpecies);
    this.combat.onPlayerWarpEvolve(nextSpecies);
    const pos = this.playerMonster.root.position;
    this.physics?.applyForceField({
      type: 'RadialImpulse',
      origin: [pos.x, pos.y, pos.z],
      radius: 18,
      strength: 42,
      element: nextSpecies.elements[0],
    });
    this.audio.playWarpEvolution(pos);
    this.environment.triggerShockwave(pos, nextSpecies.elements[0], 24);
  }

  public castSkill(skillId: string): void { this.combat.castPlayerSkill(skillId); }
  public beginSkillHold(slot: number): void { this.combat.beginPlayerSkillSlot(slot, true); }
  public releaseSkillHold(): void { this.combat.releasePlayerSkillCharge(); }
  public triggerForceField(type: ForceFieldType): void { this.combat.beginPlayerSkillSlot(FORCE_TO_SLOT[type], false); }
  public setTrainingMode(enabled: boolean): void { this.combat.setTrainingMode(enabled); }
  public setTrainingDummyPassive(passive: boolean): void { this.combat.setTrainingDummyPassive(passive); }
  public setRenderPaused(paused: boolean): void { this.renderPaused = paused; }

  public triggerRewind(): void {
    this.physics?.triggerChronoRewind();
    this.environment.rewindAllDecals();
    this.audio.playChronoRewind();
  }

  public resetDuel(enemySpeciesId?: string, enemyHpMult = 1.0, playerEffectiveHp?: number, encounterLabel?: string): void {
    this.playerMonster.root.position.set(0, 10.0, 26);
    this.playerMonster.root.rotation.y = Math.PI;
    this.flight.resetView();
    this.combat.resetDuel(this.currentBiome.id, enemySpeciesId, enemyHpMult, playerEffectiveHp, encounterLabel);
    this.triggerRewind();
  }
  public async startCampaignEncounter(spec: { sectorId: SectorId; playerSpeciesId: string; playerEffectiveHp: number; enemySpeciesId: string; enemyHpMultiplier: number; nodeTitle: string }): Promise<void> {
    if (this.currentBiome.id !== spec.sectorId) await this.setBiome(spec.sectorId);
    if (this.playerMonster.species.id !== spec.playerSpeciesId) {
      await this.playerMonster.loadSpecies(getMonsterSpecies(spec.playerSpeciesId));
    }
    this.resetDuel(spec.enemySpeciesId, spec.enemyHpMultiplier, spec.playerEffectiveHp, spec.nodeTitle);
  }
  public syncPlayerLead(speciesId: string, effectiveHp: number): void {
    if (this.playerMonster.species.id !== speciesId) this.warpEvolvePlayer(speciesId);
    this.combat.syncStatsFromMonsters(false, 1.0, effectiveHp);
  }

  public getTelemetry(): ArenaTelemetry {
    const pos = this.playerMonster.root.position;
    const envStats = this.environment.getStats();
    return {
      backend: 'WebGPU', fps: Math.round(this.fpsSmoothed), sectorId: this.currentBiome.id,
      altitude: Number(pos.y.toFixed(1)), radialDist: Number(Math.hypot(pos.x, pos.z).toFixed(1)),
      speed: Number(this.flight.velocity.length().toFixed(1)),
      grassCount: envStats.grassCount, treeCount: envStats.treeCount, isletCount: envStats.isletCount,
      activeDecals: envStats.activeDecals, maxDecals: ARENA_CONSTANTS.MAX_DECALS,
      lockOnEnabled: this.flight.lockOnEnabled, cameraPreset: this.flight.getCameraPreset(), graphicsQuality: this.graphicsQuality, timeOfDay: this.atmosphere.getTimeOfDay(), dashCooldown: this.flight.getDashCooldown(), forcefieldProximity: Number(this.forcefieldProximity.toFixed(2)),
      audioUnlocked: this.audio.isUnlocked(), audioMuted: this.audio.isMuted(),
      activeDevice: this.lastDevice, gamepadName: this.lastGamepadName,
      physics: this.physics?.getStats() ?? EMPTY_PHYSICS_STATS,
      playerMonster: this.playerMonster.getRenderInfo(), targetMonster: this.targetMonster.getRenderInfo(),
      combat: this.combat.getSnapshot(),
    };
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;

    window.removeEventListener('resize', this.handleResize);
    this.container.removeEventListener('pointerdown', this.handleFirstGesture);
    window.removeEventListener('keydown', this.handleFirstGesture);

    this.input.dispose();
    this.audio.dispose();
    this.combat.dispose();
    this.particles.dispose();
    this.spellLights.dispose();
    this.physics?.dispose();
    this.environment.dispose();
    this.playerMonster.dispose();
    this.targetMonster.dispose();
    this.assets.dispose();
    this.shockRingMesh.geometry.dispose();
    this.shockRingMat.dispose();

    this.atmosphere.disposeSky(this.scene);
    this.postFx?.pipeline.dispose();
    if (this.renderer) {
      if (this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
      this.renderer.dispose();
      this.renderer = null;
    }
  }

  private triggerShockRing(origin: THREE.Vector3, element: ElementType): void {
    this.shockPulseTime = 0;
    this.shockRingMesh.visible = true;
    this.shockRingMesh.position.set(origin.x, 0.45, origin.z);
    this.shockRingMesh.scale.setScalar(1.0);
    this.shockRingMat.color.set(SHOCK_HEX[element]).multiplyScalar(2.2);
    this.shockRingMat.opacity = 0.95;
  }

  private setupLighting(): void {
    this.hemiLight = new THREE.HemisphereLight('#a5f3fc', '#3f7d58', 1.15);
    this.scene.add(this.hemiLight);

    const sun = new THREE.DirectionalLight('#fffaf0', 2.2);
    sun.position.set(95, 115, -75);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -74, right: 74, top: 74, bottom: -74, near: 20, far: 300 });
    sun.shadow.bias = -0.0005;
    this.sunLight = sun;
    this.scene.add(sun);
  }

  private readonly handleFirstGesture = (): void => {
    this.audio.unlock();
  };

  private readonly handleResize = (): void => {
    if (!this.renderer || this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private readonly loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    if (this.renderPaused) return;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.fpsSmoothed = this.fpsSmoothed * 0.9 + Math.min(240, 1 / Math.max(0.001, rawDt)) * 0.1;

    this.stepSimulation(dt);
    this.postFx?.pipeline.render();
  };

  private stepSimulation(dt: number): void {
    const input = this.input.poll(dt);
    this.lastDevice = input.activeDevice;
    this.lastGamepadName = input.gamepadName;

    if (input.triggerLockToggle) this.toggleLockOn();
    if (input.triggerCameraPreset) this.cycleCameraPreset();
    if (input.triggerTimeOfDay) this.cycleTimeOfDay();
    if (input.pressedSkillSlot !== null) this.combat.beginPlayerSkillSlot(input.pressedSkillSlot, true);
    if (input.releasedSkillSlot !== null) this.combat.releasePlayerSkillCharge();
    if (input.triggerForceField) this.triggerForceField(input.triggerForceField);
    else if (input.triggerShockwave) this.combat.beginPlayerSkillSlot(0, false);
    if (input.triggerRewind) this.triggerRewind();
    if (input.triggerWarp) this.warpEvolvePlayer();

    const synchroEnergy = this.physics?.getStats().synchroEnergy ?? 0;
    this.camera.getWorldDirection(this.tmpCamDir);
    const { simDt, shakeIntensity } = this.combat.step(dt, this.elapsedSec, synchroEnergy, this.tmpCamDir, this.flight.lockOnEnabled, this.camera.position);

    if (simDt > 0) {
      this.elapsedSec += simDt;
      const pos = this.playerMonster.root.position;
      this.targetReticle.visible = this.flight.lockOnEnabled;
      if (this.flight.lockOnEnabled) {
        this.targetReticle.lookAt(this.camera.position);
        this.targetReticle.rotateZ(this.elapsedSec * 0.9);
      }
      const solidObstacles = [...getSectorTowerObstacles(this.currentBiome.id), ...this.environment.getTreeObstacles()];
      const res = this.flight.step(simDt, input, this.camera, this.playerMonster.root, this.targetMonster.root.position, solidObstacles, this.playerMonster.species.targetHeight, this.targetMonster.species.targetHeight);
      this.forcefieldProximity = res.forcefieldProximity;
      if (res.dashStarted) { this.audio.playDash(pos); this.impactFovBoost = Math.max(this.impactFovBoost, 8.5); }
      if (res.hitBarrier) this.audio.playBarrierContact(pos);
      if (this.shockPulseTime >= 0) {
        this.shockPulseTime += simDt;
        const t = this.shockPulseTime / 0.78;
        if (t >= 1) { this.shockPulseTime = -1; this.shockRingMesh.visible = false; }
        else {
          const radius = 1.0 + t * 34.0;
          this.shockRingMesh.scale.set(radius, 1.0 + (1 - t) * 1.5, radius);
          this.shockRingMat.opacity = (1 - t) * 0.92;
        }
      }
      this.physics?.step(simDt, this.elapsedSec, pos);
      this.playerMonster.update(simDt, this.elapsedSec, res);
      this.environment.update(simDt, this.elapsedSec, pos);
      this.particles.update(simDt, this.camera);
      this.spellLights.update(simDt);
      this.atmosphere.update(simDt);
      this.audio.updateListener(this.camera, res.speed);
    }

    // Cinematic FOV punch spring & post-processing impact pulse decay + camera shake
    if (this.impactFovBoost > 0.02 || this.camera.fov !== 58) {
      this.impactFovBoost *= Math.exp(-5.8 * dt);
      const nextFov = 58 + (this.impactFovBoost > 0.02 ? this.impactFovBoost : 0);
      if (Math.abs(this.camera.fov - nextFov) > 0.01) {
        this.camera.fov = nextFov;
        this.camera.updateProjectionMatrix();
      }
    }
    updatePostProcessBundle(this.postFx, this.camera, this.sunLight, this.atmosphere.getTimeOfDay(), dt);

    if (shakeIntensity > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * shakeIntensity * 0.8;
      this.camera.position.y += (Math.random() - 0.5) * shakeIntensity * 0.8;
    }
  }
}
