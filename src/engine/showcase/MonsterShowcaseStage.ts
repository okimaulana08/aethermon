import * as THREE from 'three/webgpu';
import { getMonsterSpecies } from '../../data/monsters.db';
import type { ElementType } from '../../types/arena';
import type { MonsterSpecies } from '../../types/monster';
import { AssetManager, type LoadedMonsterAsset, type MonsterShadingMode } from '../AssetManager';
import { buildProceduralMonster } from '../proceduralMonster';
import { getMagicSealTexture } from '../shaders/magicCircleTextures';
import { createMonsterDissolveUniforms } from '../shaders/monsterShaders';
import { lockClipHorizontalRoot, SkeletalFlightAnimator } from '../SkeletalFlightAnimator';
import { buildShowcaseStudioRig } from './studioEnv';

export type ShowcaseCameraPreset = 'front' | 'back' | 'left' | 'right' | 'closeup' | 'hero';

export interface ShowcasePoseInfo {
  id: string;
  label: string;
  duration: number;
}

export interface ShowcaseStateInfo {
  speciesId: string;
  loading: boolean;
  source: 'glb' | 'procedural';
  shadingMode: MonsterShadingMode;
  poses: ShowcasePoseInfo[];
  activePose: string;
  paused: boolean;
  autoSpin: boolean;
  timeScale: number;
  zoom: number;
  panY: number;
}

const ELEMENT_ACCENT_HEX: Record<ElementType, string> = {
  Fire: '#f97316',
  Thunder: '#38bdf8',
  Dark: '#c084fc',
};

function prettifyClipName(raw: string, idx: number): string {
  const lower = raw.toLowerCase();
  if (lower.includes('fly') || lower.includes('glide') || lower.includes('hovering') || lower.includes('walk') || lower.includes('run')) return 'Fly';
  if (lower.includes('idle') || lower.includes('hover') || lower.includes('stand')) return 'Idle';
  if (lower.includes('ult') || lower.includes('special') || lower.includes('cast') || lower.includes('roar')) return 'Ultimate';
  if (lower.includes('attack') || lower.includes('slash') || lower.includes('punch') || lower.includes('bite')) return 'Attack';
  if (lower.includes('hit') || lower.includes('hurt') || lower.includes('damage')) return 'Hit';
  return raw.length > 0 ? raw.slice(0, 14) : `Pose ${idx + 1}`;
}

/**
 * Interactive Pure WebGPU 3D Monster Showcase Turntable Studio:
 * Supports 360° orbit drag, pitch tilt, zoom in/out, vertical framing pan, auto-turntable,
 * embedded GLB animation playback (Idle / Fly / Attack / Ultimate / Hit), slow-motion & freeze-frame!
 */
export class MonsterShowcaseStage {
  private readonly container: HTMLElement;
  private readonly onStateChange: (info: ShowcaseStateInfo) => void;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly assets = new AssetManager();
  private readonly flightAnim = new SkeletalFlightAnimator();
  private readonly stageRoot = new THREE.Group();
  private readonly modelAnchor = new THREE.Group();
  private readonly dissolveUniforms = createMonsterDissolveUniforms('#f97316');

  private renderer: THREE.WebGPURenderer | null = null;
  private studioEnvTex: THREE.CanvasTexture | null = null;
  private studioFloorTex: THREE.CanvasTexture | null = null;
  private accentLight: THREE.PointLight | null = null;
  private ringOuter: THREE.Mesh | null = null;
  private ringInner: THREE.Mesh | null = null;
  private ringMat: THREE.MeshBasicNodeMaterial | null = null;

  private activeSpecies: MonsterSpecies = getMonsterSpecies('MON_005');
  private activeAsset: LoadedMonsterAsset | null = null;
  private proceduralObj: THREE.Group | null = null;
  private proceduralDisposables: Array<{ dispose: () => void }> = [];
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private currentAction: THREE.AnimationAction | null = null;
  private poses: ShowcasePoseInfo[] = [];
  private activePoseId = 'idle';
  private sourceKind: 'glb' | 'procedural' = 'glb';
  private shadingMode: MonsterShadingMode = 'studio-pbr';
  private loading = false;
  private loadGen = 0;

  private targetYaw = 0.25;
  private currentYaw = 0.25;
  private targetPitch = 0.08;
  private currentPitch = 0.08;
  private targetZoom = 1.0;
  private currentZoom = 1.0;
  private targetPanY = 0.0;
  private currentPanY = 0.0;
  private baseDistance = 9.5;
  private autoSpin = true;
  private paused = false;
  private timeScale = 1.0;

  private dragging = false;
  private dragPointerId: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private rafId: number | null = null;
  private lastMs = 0;
  private elapsed = 0;
  private disposed = false;

  constructor(container: HTMLElement, onStateChange: (info: ShowcaseStateInfo) => void) {
    this.container = container;
    this.onStateChange = onStateChange;
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.15, 220);
    this.scene.background = new THREE.Color('#070c1a');
    this.scene.fog = new THREE.FogExp2('#070c1a', 0.012);
    this.scene.add(this.stageRoot, this.modelAnchor);
  }

  public async init(initialSpeciesId: string): Promise<boolean> {
    try {
      const renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(Math.max(1, this.container.clientWidth), Math.max(1, this.container.clientHeight));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.95;
      await renderer.init();
      if (this.disposed) { renderer.dispose(); return false; }

      this.renderer = renderer;
      Object.assign(renderer.domElement.style, { display: 'block', width: '100%', height: '100%', cursor: 'grab' });
      this.container.appendChild(renderer.domElement);

      this.buildStudioLightingAndPedestal();
      this.bindInputEvents();

      this.lastMs = performance.now();
      this.rafId = requestAnimationFrame(this.loop);
      await this.loadSpecies(initialSpeciesId);
      return true;
    } catch {
      return false;
    }
  }

  public async loadSpecies(speciesId: string): Promise<void> {
    const gen = ++this.loadGen;
    const species = getMonsterSpecies(speciesId);
    this.activeSpecies = species;
    this.loading = true;
    this.emitState();

    this.clearCurrentModel();
    const elemHex = ELEMENT_ACCENT_HEX[species.elements[0]];
    const [wxMin, wxMax] = species.wingXBounds ?? [0.14, 0.36];
    const u = this.dissolveUniforms;
    u.uDissolveColor.value.set(elemHex);
    u.uDissolve.value = 0;
    u.uWingAxisX.value = species.wingAxis === 'x' ? 1.0 : 0.0;
    u.uWingXMin.value = wxMin; u.uWingXMax.value = wxMax;
    u.uWingMinY.value = species.wingMinY ?? 0.36; u.uWingHingeY.value = species.wingHingeY ?? 0.5;
    u.uWingStartSpan.value = species.wingStartSpan ?? 0.12;
    u.uWingAmp.value = species.hasGlbWings ? 1.0 : 0.0;
    if (this.accentLight) this.accentLight.color.set(elemHex);
    if (this.ringMat) {
      this.ringMat.map = getMagicSealTexture(species.elements[0], 'star');
      this.ringMat.color.set(elemHex).multiplyScalar(1.35);
      this.ringMat.needsUpdate = true;
    }

    const loaded = await this.assets.loadMonsterInstance(species, this.dissolveUniforms, this.shadingMode);
    if (this.disposed || gen !== this.loadGen) {
      if (loaded) for (const d of loaded.disposables) d.dispose();
      return;
    }

    const h = Math.max(2.6, species.targetHeight);
    this.baseDistance = Math.max(6.2, h * 1.95);
    this.targetZoom = 1.0; this.targetPanY = 0;

    if (loaded) {
      this.activeAsset = loaded;
      this.sourceKind = 'glb';
      loaded.scene.position.y = h * 0.5 + 0.32;
      this.modelAnchor.add(loaded.scene);
      this.flightAnim.bind(loaded.scene);
      this.mixer = new THREE.AnimationMixer(loaded.scene);
      this.actions.clear(); this.poses = [];
      const usedLabels = new Set<string>();

      loaded.animations.forEach((clip, idx) => {
        const lower = clip.name.toLowerCase();
        lockClipHorizontalRoot(clip, lower.includes('idle') || lower.includes('fly') || lower.includes('hover'));
        let label = prettifyClipName(clip.name, idx);
        if (usedLabels.has(label)) label = `${label} ${idx + 1}`;
        usedLabels.add(label);
        const id = label.toLowerCase().replace(/\s+/g, '_');
        const action = this.mixer!.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        this.actions.set(id, action);
        this.poses.push({ id, label, duration: Number(clip.duration.toFixed(2)) });
      });

      const defaultPose = this.poses.find((p) => p.id === 'idle')?.id ?? this.poses[0]?.id ?? 'idle';
      this.activePoseId = defaultPose;
      const firstAction = this.actions.get(defaultPose);
      if (firstAction) { firstAction.reset().play(); this.currentAction = firstAction; }
    } else {
      this.sourceKind = 'procedural';
      this.dissolveUniforms.uWingAmp.value = 0.0;
      const proc = buildProceduralMonster(species, this.dissolveUniforms);
      proc.root.position.y = h * 0.5 + 0.35;
      this.proceduralObj = proc.root;
      this.proceduralDisposables = proc.disposables;
      this.modelAnchor.add(proc.root);
      this.poses = [{ id: 'idle', label: 'Idle Hover', duration: 2.0 }];
      this.activePoseId = 'idle';
    }

    this.loading = false;
    this.emitState();
  }

  public playPose(poseId: string): void {
    const next = this.actions.get(poseId);
    if (!next) return;
    if (this.currentAction === next) {
      next.reset().play();
    } else {
      next.reset().setEffectiveWeight(1).play();
      if (this.currentAction) this.currentAction.crossFadeTo(next, 0.22, false);
      this.currentAction = next;
    }
    this.activePoseId = poseId;
    this.paused = false;
    this.emitState();
  }

  public setPreset(preset: ShowcaseCameraPreset): void {
    this.autoSpin = false;
    if (preset === 'front') { this.targetYaw = 0; this.targetPitch = 0.06; this.targetZoom = 1.0; this.targetPanY = 0; }
    else if (preset === 'back') { this.targetYaw = Math.PI; this.targetPitch = 0.1; this.targetZoom = 1.06; this.targetPanY = 0; }
    else if (preset === 'left') { this.targetYaw = -Math.PI / 2; this.targetPitch = 0.06; this.targetZoom = 1.02; this.targetPanY = 0; }
    else if (preset === 'right') { this.targetYaw = Math.PI / 2; this.targetPitch = 0.06; this.targetZoom = 1.02; this.targetPanY = 0; }
    else if (preset === 'closeup') { this.targetYaw = 0.18; this.targetPitch = 0.05; this.targetZoom = 0.54; this.targetPanY = 0.28; }
    else { this.targetYaw = 0.38; this.targetPitch = -0.05; this.targetZoom = 0.94; this.targetPanY = 0.04; }
    this.emitState();
  }

  public setZoom(z: number): void {
    this.targetZoom = Math.max(0.48, Math.min(2.25, z));
    this.emitState();
  }

  public zoomBy(delta: number): void { this.setZoom(this.targetZoom + delta); }

  public setPanY(v: number): void {
    this.targetPanY = Math.max(-0.35, Math.min(0.45, v));
    this.emitState();
  }

  public toggleAutoSpin(): void { this.autoSpin = !this.autoSpin; this.emitState(); }
  public togglePause(): void { this.paused = !this.paused; this.emitState(); }
  public setTimeScale(scale: number): void { this.timeScale = scale; this.emitState(); }
  public toggleShadingMode(): void {
    this.shadingMode = this.shadingMode === 'studio-pbr' ? 'toon' : 'studio-pbr';
    void this.loadSpecies(this.activeSpecies.id);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.unbindInputEvents();
    this.clearCurrentModel();
    this.assets.dispose();
    this.studioEnvTex?.dispose();
    this.studioFloorTex?.dispose();
    this.stageRoot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material instanceof THREE.Material) m.material.dispose();
    });
    if (this.renderer) {
      if (this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
      this.renderer.dispose();
      this.renderer = null;
    }
  }

  private buildStudioLightingAndPedestal(): void {
    const rig = buildShowcaseStudioRig(this.scene, this.stageRoot);
    this.studioEnvTex = rig.envTex;
    this.studioFloorTex = rig.floorTex;
    this.accentLight = rig.accentLight;
    this.ringOuter = rig.ringOuter;
    this.ringInner = rig.ringInner;
    this.ringMat = rig.ringMat;
  }

  private clearCurrentModel(): void {
    this.mixer?.stopAllAction(); this.mixer = null; this.actions.clear(); this.currentAction = null;
    this.flightAnim.clear();
    if (this.activeAsset) {
      this.modelAnchor.remove(this.activeAsset.scene);
      for (const d of this.activeAsset.disposables) d.dispose();
      this.activeAsset = null;
    }
    if (this.proceduralObj) {
      this.modelAnchor.remove(this.proceduralObj);
      for (const d of this.proceduralDisposables) d.dispose();
      this.proceduralDisposables = []; this.proceduralObj = null;
    }
  }

  private emitState(): void {
    this.onStateChange({
      speciesId: this.activeSpecies.id, loading: this.loading, source: this.sourceKind,
      shadingMode: this.shadingMode,
      poses: this.poses, activePose: this.activePoseId, paused: this.paused,
      autoSpin: this.autoSpin, timeScale: this.timeScale,
      zoom: Number(this.targetZoom.toFixed(2)), panY: Number(this.targetPanY.toFixed(2)),
    });
  }

  private readonly loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastMs) / 1000));
    this.lastMs = nowMs;

    const animDt = this.paused ? 0 : rawDt * this.timeScale;
    this.elapsed += animDt;

    if (this.autoSpin && !this.dragging) this.targetYaw += rawDt * 0.42;

    const smooth = 1 - Math.exp(-10 * rawDt);
    this.currentYaw += (this.targetYaw - this.currentYaw) * smooth;
    this.currentPitch += (this.targetPitch - this.currentPitch) * smooth;
    this.currentZoom += (this.targetZoom - this.currentZoom) * smooth;
    this.currentPanY += (this.targetPanY - this.currentPanY) * smooth;

    if (this.mixer && animDt > 0) this.mixer.update(animDt);

    // Keep wings gently flapping, clear arms outward from legs, and stand proudly on grounded Idle!
    const isActionPose = this.activePoseId !== 'idle' && this.activePoseId !== 'fly';
    if (this.activeAsset && !this.paused) {
      this.dissolveUniforms.uWingPhase.value = this.elapsed * 3.8;
      if (!isActionPose) {
        const isFly = this.activePoseId === 'fly';
        this.flightAnim.apply(
          animDt, this.elapsed, this.modelAnchor,
          { speed: isFly ? 14 : 0, forwardSpeed: isFly ? 12 : 0, strafeSpeed: 0, verticalSpeed: 0, dashing: false },
          false,
          isFly,
          !isFly,
        );
      }
    }
    if (this.proceduralObj && !this.paused) {
      this.proceduralObj.position.y = this.activeSpecies.targetHeight * 0.5 + 0.35 + Math.sin(this.elapsed * 2.6) * 0.16;
    }

    if (this.ringOuter) this.ringOuter.rotation.z += rawDt * 0.28;
    if (this.ringInner) this.ringInner.rotation.z -= rawDt * 0.45;

    const h = Math.max(2.6, this.activeSpecies.targetHeight);
    const dist = this.baseDistance * this.currentZoom;
    const lookY = h * (0.52 + this.currentPanY);
    this.camera.position.set(
      Math.sin(this.currentYaw) * Math.cos(this.currentPitch) * dist,
      Math.max(0.5, lookY + Math.sin(this.currentPitch) * dist),
      Math.cos(this.currentYaw) * Math.cos(this.currentPitch) * dist,
    );
    this.camera.lookAt(0, lookY, 0);
    this.renderer?.render(this.scene, this.camera);
  };

  private bindInputEvents(): void {
    window.addEventListener('resize', this.handleResize);
    this.container.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.container.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  private unbindInputEvents(): void {
    window.removeEventListener('resize', this.handleResize);
    this.container.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.container.removeEventListener('wheel', this.handleWheel);
  }

  private readonly handleResize = (): void => {
    if (!this.renderer || this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer.setSize(w, h);
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.dragging = true; this.dragPointerId = e.pointerId; this.lastX = e.clientX; this.lastY = e.clientY;
    if (this.renderer) this.renderer.domElement.style.cursor = 'grabbing';
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (!this.dragging || e.pointerId !== this.dragPointerId) return;
    this.targetYaw -= (e.clientX - this.lastX) * 0.0085;
    this.targetPitch = Math.max(-0.42, Math.min(0.78, this.targetPitch + (e.clientY - this.lastY) * 0.0065));
    this.lastX = e.clientX; this.lastY = e.clientY;
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (e.pointerId === this.dragPointerId) {
      this.dragging = false; this.dragPointerId = null;
      if (this.renderer) this.renderer.domElement.style.cursor = 'grab';
    }
  };

  private readonly handleWheel = (e: WheelEvent): void => { e.preventDefault(); this.zoomBy(e.deltaY * 0.0011); };
}
