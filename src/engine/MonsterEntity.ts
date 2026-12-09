import * as THREE from 'three/webgpu';
import type {
  BoneSocketName,
  MonsterAnimState,
  MonsterRenderInfo,
  MonsterSpecies,
} from '../types/monster';
import type { AssetManager } from './AssetManager';
import { AerialFlightVfx } from './AerialFlightVfx';
import { buildProceduralMonster, type ProceduralRigParts } from './proceduralMonster';
import { createMonsterDissolveUniforms, type MonsterDissolveUniforms } from './shaders/monsterShaders';
import { lockClipHorizontalRoot, SkeletalFlightAnimator } from './SkeletalFlightAnimator';

export interface AerialPoseInput {
  speed: number;
  forwardSpeed: number;
  strafeSpeed: number;
  verticalSpeed: number;
  dashing: boolean;
  dashStarted?: boolean;
}

const SOCKET_FALLBACK_PATTERNS: Record<BoneSocketName, readonly string[]> = {
  socket_mouth: ['socket_mouth', 'mouth', 'jaw', 'head', 'mixamorighead'],
  socket_weapon_r: ['socket_weapon_r', 'weapon_r', 'r_hand', 'righthand', 'hand_r', 'mixamorigrighthand'],
  socket_core: ['socket_core', 'core', 'spine02', 'spine2', 'chest', 'spine01', 'spine1', 'mixamorigspine2'],
};

const SOCKET_DEFAULT_OFFSETS: Record<BoneSocketName, [number, number, number]> = {
  socket_mouth: [0, 0.55, 1.4],
  socket_weapon_r: [0.85, 0.05, 1.4],
  socket_core: [0, 0.15, 1.2],
};
interface ActiveAction {
  state: 'attack' | 'ultimate' | 'hit';
  elapsed: number;
  duration: number;
  releaseAt: number;
  released: boolean;
  onRelease?: () => void;
}
interface WarpSequence {
  phase: 'out' | 'loading' | 'in';
  elapsed: number;
  nextSpecies: MonsterSpecies;
}

export class MonsterEntity {
  public readonly root = new THREE.Group();
  public species: MonsterSpecies;

  private readonly assets: AssetManager;
  private readonly visualAnchor = new THREE.Group();
  private readonly flightVfx: AerialFlightVfx;
  private readonly skeletalFlight = new SkeletalFlightAnimator();
  private readonly dissolveUniforms: MonsterDissolveUniforms;
  private readonly sockets = new Map<BoneSocketName, THREE.Object3D>();
  private readonly actions = new Map<MonsterAnimState, THREE.AnimationAction>();

  private currentVisual: THREE.Group | null = null;
  private currentDisposables: Array<{ dispose: () => void }> = [];
  private proceduralParts: ProceduralRigParts | null = null;
  private mixer: THREE.AnimationMixer | null = null;

  private sourceKind: 'glb' | 'procedural' = 'procedural';
  private activeAnim: MonsterAnimState = 'idle';
  private activeAction: ActiveAction | null = null;
  private warp: WarpSequence | null = null;
  private hitFlash = 0;
  private loadGeneration = 0;
  private disposed = false;

  constructor(initialSpecies: MonsterSpecies, assets: AssetManager) {
    this.species = initialSpecies;
    this.assets = assets;
    this.dissolveUniforms = createMonsterDissolveUniforms(initialSpecies.palette.accent);
    this.flightVfx = new AerialFlightVfx(initialSpecies.palette.accent, initialSpecies.palette.wing, initialSpecies.targetHeight, initialSpecies.elements[0], initialSpecies.stage);
    this.root.name = `MonsterEntity_${initialSpecies.id}`;
    this.root.add(this.visualAnchor, this.flightVfx.group);

    // Mount immediate procedural mesh synchronously so frame 1 is never empty/black
    this.mountProcedural(initialSpecies);
    void this.loadSpecies(initialSpecies);
  }
  public async loadSpecies(species: MonsterSpecies): Promise<void> {
    if (this.disposed) return;
    this.species = species;
    this.root.name = `MonsterEntity_${species.id}`;
    this.dissolveUniforms.uDissolveColor.value.set(species.palette.accent);
    this.flightVfx.setPalette(species.palette.accent, species.palette.wing, species.targetHeight, species.elements[0], species.stage);
    const gen = ++this.loadGeneration;
    const loaded = await this.assets.loadMonsterInstance(species, this.dissolveUniforms);
    if (this.disposed || gen !== this.loadGeneration) {
      if (loaded) for (const d of loaded.disposables) d.dispose();
      return;
    }

    if (loaded) {
      this.clearVisual();
      this.currentVisual = loaded.scene;
      this.currentDisposables = loaded.disposables;
      this.proceduralParts = null;
      this.sourceKind = 'glb';
      const [wxMin, wxMax] = species.wingXBounds ?? [0.14, 0.36];
      const u = this.dissolveUniforms;
      u.uWingAxisX.value = species.wingAxis === 'x' ? 1.0 : 0.0;
      u.uWingXMin.value = wxMin; u.uWingXMax.value = wxMax;
      u.uWingMinY.value = species.wingMinY ?? 0.36; u.uWingHingeY.value = species.wingHingeY ?? 0.5;
      u.uWingStartSpan.value = species.wingStartSpan ?? 0.12;
      u.uWingAmp.value = species.hasGlbWings ? 1.0 : 0.0;
      this.visualAnchor.add(loaded.scene);
      this.resolveSockets(loaded.scene);
      this.bindAnimationClips(loaded.scene, loaded.animations);
      this.skeletalFlight.bind(loaded.scene);
    } else {
      this.mountProcedural(species);
    }
  }
  /** Mid-Air Warp Evolution using bottom-to-top Digital Dissolve & Wireframe Shader. */
  public warpEvolveTo(nextSpecies: MonsterSpecies): void {
    if (this.disposed) return;
    this.dissolveUniforms.uDissolveColor.value.set(nextSpecies.stage === 'Sovereign' ? '#fde047' : '#38bdf8');
    this.warp = { phase: 'out', elapsed: 0, nextSpecies };
  }

  public playAction(state: 'attack' | 'ultimate' | 'hit', onRelease?: () => void): void {
    const duration = state === 'ultimate' ? 0.9 : state === 'hit' ? 0.35 : 0.45;
    const releaseAt =
      state === 'ultimate'
        ? this.species.ultimateReleaseSec
        : state === 'attack'
          ? this.species.attackReleaseSec
          : duration + 1;

    this.activeAction = {
      state,
      elapsed: 0,
      duration,
      releaseAt,
      released: false,
      onRelease,
    };
    this.activeAnim = state;
    if (state === 'hit') this.hitFlash = 1.0;

    const clipAction = this.actions.get(state);
    if (clipAction) {
      clipAction.reset().setLoop(THREE.LoopOnce, 1);
      clipAction.clampWhenFinished = false;
      clipAction.fadeIn(0.1).play();
    }
  }

  public getSocketWorldPosition(
    socketName: BoneSocketName,
    out = new THREE.Vector3(),
  ): THREE.Vector3 {
    const node = this.sockets.get(socketName);
    if (node) {
      this.root.updateMatrixWorld(true);
      return node.getWorldPosition(out);
    }
    const [ox, oy, oz] = SOCKET_DEFAULT_OFFSETS[socketName];
    return out.set(ox, oy, oz).applyMatrix4(this.root.matrixWorld);
  }

  public update(dt: number, elapsed: number, pose: number | AerialPoseInput, strafeFallback = 0): void {
    if (this.disposed) return;
    const flight: AerialPoseInput =
      typeof pose === 'number'
        ? { speed: pose, forwardSpeed: pose, strafeSpeed: strafeFallback * 18, verticalSpeed: 0, dashing: false }
        : pose;

    if (flight.dashStarted) this.flightVfx.triggerDashBurst();

    // 1. Update Warp Evolution Digital Dissolve progression
    if (this.warp) this.stepWarpSequence(dt);

    // 2. Update timed Action & Animation Release Timestamp (0.22s attack / 0.45s ultimate)
    if (this.activeAction) {
      this.activeAction.elapsed += dt;
      if (!this.activeAction.released && this.activeAction.elapsed >= this.activeAction.releaseAt) {
        this.activeAction.released = true;
        this.activeAction.onRelease?.();
      }
      if (this.activeAction.elapsed >= this.activeAction.duration) this.activeAction = null;
    }

    // 3. Locomotion state & hit flash decay
    if (!this.activeAction) {
      const nextLocomotion: MonsterAnimState = flight.speed > 2.2 ? 'fly' : 'idle';
      if (nextLocomotion !== this.activeAnim) this.transitionLoopAction(nextLocomotion);
    }

    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 3.8);
      this.dissolveUniforms.uHitFlash.value = this.hitFlash;
    }

    // 4. Advance GLB AnimationMixer at crisp, weighty speed (no floaty rubber slowdown!)
    if (this.mixer) {
      const rate = this.activeAction ? 1.0 : this.activeAnim === 'fly' ? 1.0 : 0.92;
      this.mixer.update(dt * rate);
    }

    const strafeNorm = Math.max(-1, Math.min(1, flight.strafeSpeed / 22));
    if (this.proceduralParts) {
      this.animateProceduralRig(dt, elapsed, flight.speed, strafeNorm);
    } else {
      this.applyGlbAerialPose(dt, elapsed, flight, strafeNorm);
      const nativeFlyPlaying = this.activeAnim === 'fly' && this.actions.has('fly');
      this.skeletalFlight.apply(dt, elapsed, this.root, flight, this.activeAction !== null, nativeFlyPlaying);
    }
    this.flightVfx.update(dt, elapsed, this.root, flight.speed, flight.dashing);
  }

  public getRenderInfo(): MonsterRenderInfo {
    return {
      speciesId: this.species.id, speciesName: this.species.name, stage: this.species.stage,
      source: this.sourceKind, activeAnim: this.activeAnim,
      dissolving: this.warp !== null, socketsFound: this.sockets.size,
    };
  }
  public dispose(): void {
    this.disposed = true;
    this.clearVisual();
    this.flightVfx.dispose();
    this.root.clear();
  }
  private mountProcedural(species: MonsterSpecies): void {
    this.clearVisual();
    const built = buildProceduralMonster(species, this.dissolveUniforms);
    this.currentVisual = built.root;
    this.currentDisposables = built.disposables;
    this.proceduralParts = built.parts;
    this.sourceKind = 'procedural';
    this.dissolveUniforms.uWingAmp.value = 0.0;
    this.visualAnchor.add(built.root);
    this.sockets.clear();
    this.sockets.set('socket_mouth', built.sockets.socket_mouth);
    this.sockets.set('socket_weapon_r', built.sockets.socket_weapon_r);
    this.sockets.set('socket_core', built.sockets.socket_core);
  }

  private resolveSockets(sceneRoot: THREE.Object3D): void {
    this.sockets.clear();
    const allNodes: Array<{ lower: string; obj: THREE.Object3D }> = [];
    sceneRoot.traverse((obj) => {
      if (obj.name) allNodes.push({ lower: obj.name.toLowerCase().replace(/:/g, ''), obj });
    });

    for (const socketName of ['socket_mouth', 'socket_weapon_r', 'socket_core'] as const) {
      const patterns = SOCKET_FALLBACK_PATTERNS[socketName];
      let found: THREE.Object3D | null = null;
      for (const pat of patterns) {
        const hit = allNodes.find((n) => n.lower === pat || n.lower.includes(pat));
        if (hit) {
          found = hit.obj;
          break;
        }
      }
      if (!found) {
        // Blueprint Section 4.D fallback anchor at z + 1.4
        const anchor = new THREE.Object3D();
        anchor.name = socketName;
        anchor.position.set(...SOCKET_DEFAULT_OFFSETS[socketName]);
        sceneRoot.add(anchor);
        found = anchor;
      }
      this.sockets.set(socketName, found);
    }
  }

  private bindAnimationClips(sceneRoot: THREE.Object3D, clips: THREE.AnimationClip[]): void {
    this.actions.clear();
    if (clips.length === 0) {
      this.mixer = null;
      return;
    }

    this.mixer = new THREE.AnimationMixer(sceneRoot);
    const findClip = (keywords: readonly string[]) =>
      clips.find((c) => keywords.some((k) => c.name.toLowerCase().includes(k)));

    // Strictly NEVER map 'run' or 'walk' to aerial 'fly' — soaring uses hover/fly clips + aerodynamic rig tilt
    const mapping: Array<[MonsterAnimState, readonly string[]]> = [
      ['idle', ['idle', 'stand', 'hover']], ['fly', ['fly', 'glide', 'hover', 'levitate']],
      ['attack', ['attack', 'slash', 'punch', 'shoot', 'cast']],
      ['ultimate', ['ultimate', 'special', 'skill', 'cast_a_spell', 'roar']],
      ['hit', ['hit', 'damage', 'flinch', 'hurt']],
    ];
    for (const [state, keys] of mapping) {
      const clip = findClip(keys) ?? (state === 'idle' ? clips[0] : undefined);
      if (clip) {
        if (state === 'idle' || state === 'fly') lockClipHorizontalRoot(clip, true);
        this.actions.set(state, this.mixer.clipAction(clip));
      }
    }
    (this.actions.get('idle') ?? this.actions.get('fly'))?.play();
  }

  private transitionLoopAction(next: MonsterAnimState): void {
    const prevAction = this.actions.get(this.activeAnim);
    const nextAction = this.actions.get(next) ?? this.actions.get('idle');
    this.activeAnim = next;
    if (nextAction && nextAction !== prevAction) {
      nextAction.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.18).play();
      prevAction?.fadeOut(0.18);
    }
  }

  private stepWarpSequence(dt: number): void {
    const w = this.warp;
    if (!w) return;

    w.elapsed += dt;
    if (w.phase === 'out') {
      const t = Math.min(1, w.elapsed / 0.46);
      this.dissolveUniforms.uDissolve.value = t;
      this.visualAnchor.rotation.y += dt * 7.5;
      if (t >= 1) {
        w.phase = 'loading';
        w.elapsed = 0;
        void this.loadSpecies(w.nextSpecies).then(() => {
          if (this.warp === w) {
            w.phase = 'in';
            w.elapsed = 0;
          }
        });
      }
    } else if (w.phase === 'in') {
      const t = Math.min(1, w.elapsed / 0.52);
      this.dissolveUniforms.uDissolve.value = 1.0 - t;
      this.visualAnchor.rotation.y *= Math.max(0, 1 - dt * 10);
      const pop = 0.85 + Math.sin(t * Math.PI * 0.5) * 0.15;
      this.visualAnchor.scale.setScalar(pop);
      if (t >= 1) {
        this.dissolveUniforms.uDissolve.value = 0.0;
        this.visualAnchor.rotation.y = 0;
        this.visualAnchor.scale.setScalar(1.0);
        this.warp = null;
      }
    }
  }

  private animateProceduralRig(
    dt: number,
    elapsed: number,
    flightSpeed: number,
    strafeBank: number,
  ): void {
    const parts = this.proceduralParts;
    if (!parts) return;

    const speedRatio = Math.min(1, flightSpeed / 32);
    const flapFreq = 5.2 + speedRatio * 7.5;
    const flapAmp = 0.26 + speedRatio * 0.26;

    for (let i = 0; i < parts.leftWings.length; i++) {
      const phaseOff = i * 0.55;
      const angle = Math.sin(elapsed * flapFreq - phaseOff) * flapAmp;
      parts.leftWings[i].rotation.z = angle;
      parts.rightWings[i].rotation.z = -angle;
    }

    parts.tailPivot.rotation.y = Math.sin(elapsed * (3.2 + speedRatio * 3.0)) * 0.28;
    parts.headPivot.rotation.x = Math.sin(elapsed * 2.1) * 0.06;

    if (parts.haloRing) {
      parts.haloRing.rotation.z = elapsed * 1.4;
    }

    // Hover bob + action poses
    let lungeZ = 0;
    let pitchX = speedRatio * 0.22;
    let rightArmX = -0.15 + Math.sin(elapsed * 2.6) * 0.08;

    if (this.activeAction) {
      const p = this.activeAction.elapsed / this.activeAction.duration;
      if (this.activeAction.state === 'attack') {
        const swing = Math.sin(p * Math.PI);
        lungeZ = swing * 0.85;
        rightArmX = -1.35 * swing;
      } else if (this.activeAction.state === 'ultimate') {
        const charge = p < 0.5 ? p * 2 : 1 - (p - 0.5) * 2;
        pitchX = -0.24 * charge;
        rightArmX = -1.65 * charge;
        lungeZ = p > 0.45 ? Math.sin((p - 0.45) * Math.PI * 1.8) * 1.15 : -0.35 * charge;
      } else if (this.activeAction.state === 'hit') {
        pitchX = -0.35 * (1 - p);
        lungeZ = -0.65 * (1 - p);
      }
    }

    parts.rightArmPivot.rotation.x = rightArmX;
    parts.leftArmPivot.rotation.x = -rightArmX * 0.45;
    this.visualAnchor.position.y = Math.sin(elapsed * 2.8) * 0.24;
    this.visualAnchor.position.z += (lungeZ - this.visualAnchor.position.z) * Math.min(1, dt * 14);
    this.visualAnchor.rotation.x += (pitchX - this.visualAnchor.rotation.x) * Math.min(1, dt * 10);
    this.visualAnchor.rotation.z += (-strafeBank * 0.4 - this.visualAnchor.rotation.z) * Math.min(1, dt * 8);
  }

  private applyGlbAerialPose(dt: number, elapsed: number, flight: AerialPoseInput, strafeNorm: number): void {
    // Advance biological GPU wing-flap rhythm + emit wind-gust downwash ring on every downstroke!
    const flapFreq = flight.dashing ? 9.5 : 5.2 + Math.min(3.0, flight.speed * 0.12) + Math.max(0, flight.verticalSpeed) * 0.2;
    const prevSin = Math.sin(this.dissolveUniforms.uWingPhase.value);
    this.dissolveUniforms.uWingPhase.value += dt * flapFreq;
    if (this.species.hasGlbWings && prevSin >= 0 && Math.sin(this.dissolveUniforms.uWingPhase.value) < 0) this.flightVfx.triggerWingDownwash(this.root);
    const fwdNorm = Math.max(-1, Math.min(1, flight.forwardSpeed / 22));
    const dashBoost = flight.dashing ? 0.2 : 0;
    let targetPitch = (fwdNorm >= 0 ? fwdNorm * 0.34 + dashBoost : fwdNorm * 0.18) - flight.verticalSpeed * 0.012 + 0.04;
    let targetLunge = fwdNorm * 0.18;
    if (this.activeAction) {
      const p = this.activeAction.elapsed / this.activeAction.duration;
      const rel = this.activeAction.releaseAt / Math.max(0.05, this.activeAction.duration);
      if (this.activeAction.state === 'attack') {
        targetPitch = p < rel ? -0.1 : 0.16 * (1 - p);
        targetLunge = p < rel ? -0.26 : p < rel + 0.25 ? 0.72 : -0.22 * (1 - p);
      } else if (this.activeAction.state === 'ultimate') {
        targetPitch = p < rel ? -0.22 : -0.08 * Math.sin(p * Math.PI);
        targetLunge = p < rel ? -0.34 : p < rel + 0.22 ? 0.92 : -0.35 * (1 - p);
      } else if (this.activeAction.state === 'hit') { targetPitch = -0.28 * (1 - p); targetLunge = -0.48 * (1 - p); }
    }
    const wingBeatLift = this.species.hasGlbWings ? -Math.cos(this.dissolveUniforms.uWingPhase.value) * (flight.dashing ? 0.05 : 0.11) : Math.sin(elapsed * 2.2) * 0.1;
    this.visualAnchor.position.y = wingBeatLift;
    this.visualAnchor.position.z += (targetLunge - this.visualAnchor.position.z) * Math.min(1, dt * 12);
    this.visualAnchor.rotation.x += (targetPitch - this.visualAnchor.rotation.x) * Math.min(1, dt * 9);
    this.visualAnchor.rotation.z += (strafeNorm * 0.22 - this.visualAnchor.rotation.z) * Math.min(1, dt * 9);
  }

  private clearVisual(): void {
    this.mixer?.stopAllAction();
    this.mixer = null;
    this.actions.clear();
    this.sockets.clear();
    this.skeletalFlight.clear();
    this.proceduralParts = null;
    if (this.currentVisual) {
      this.visualAnchor.remove(this.currentVisual);
      this.currentVisual = null;
    }
    for (const d of this.currentDisposables) d.dispose();
    this.currentDisposables = [];
  }
}
