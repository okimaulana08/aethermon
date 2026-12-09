import type { CombatSnapshot } from './combat';
import type { MonsterRenderInfo } from './monster';
import type { ForceFieldType, PhysicsStats } from './physics';

export type SectorId = 'SEC_01' | 'SEC_02' | 'SEC_03';

export type ElementType = 'Fire' | 'Thunder' | 'Dark';

export type InputDeviceKind = 'keyboard' | 'touch' | 'gamepad';

export type CameraDistancePreset = 'close' | 'mid' | 'wide';

export type GraphicsQuality = 'high' | 'ultra';

export type TimeOfDayMood = 'day' | 'sunset' | 'night';

export interface BiomeConfig {
  id: SectorId;
  name: string;
  subtitle: string;
  defaultElement: ElementType;
  gravity: number;
  skyZenith: string;
  skyMid: string;
  skyHorizon: string;
  sunColor: string;
  sunPosition: [number, number, number];
  fogColor: string;
  fogDensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunIntensity: number;
  groundBaseColor: string;
  groundAccentColor: string;
  cliffColor: string;
  grassCount: number;
  grassBaseColor: string;
  grassTipColor: string;
  grassGlowColor: string;
  grassGlowStrength: number;
  grassPulseSpeed: number;
  treeCount: number;
  treeTrunkColor: string;
  treeCanopyPrimary: string;
  treeCanopySecondary: string;
  treeRimColor: string;
  isletRockColor: string;
  isletCoreColor: string;
  forcefieldColor: string;
  moteColor: string;
}

export interface InputState {
  moveX: number;
  moveZ: number;
  vertical: number; // -1 descend .. +1 ascend
  dash: boolean;
  triggerDashBurst: boolean;
  cameraYawDelta: number;
  cameraPitchDelta: number;
  zoomDelta: number;
  triggerShockwave: boolean;
  triggerForceField: ForceFieldType | null;
  pressedSkillSlot: number | null;
  heldSkillSlot: number | null;
  releasedSkillSlot: number | null;
  triggerRewind: boolean;
  triggerLockToggle: boolean;
  triggerCameraPreset: boolean;
  triggerTimeOfDay: boolean;
  triggerWarp: boolean;
  activeDevice: InputDeviceKind;
  gamepadName: string | null;
}

export interface ArenaTelemetry {
  backend: 'WebGPU';
  fps: number;
  sectorId: SectorId;
  altitude: number;
  radialDist: number;
  speed: number;
  grassCount: number;
  treeCount: number;
  isletCount: number;
  activeDecals: number;
  maxDecals: number;
  lockOnEnabled: boolean;
  cameraPreset: CameraDistancePreset;
  graphicsQuality: GraphicsQuality;
  timeOfDay: TimeOfDayMood;
  dashCooldown: number;
  forcefieldProximity: number;
  audioUnlocked: boolean;
  audioMuted: boolean;
  activeDevice: InputDeviceKind;
  gamepadName: string | null;
  physics: PhysicsStats;
  playerMonster: MonsterRenderInfo;
  targetMonster: MonsterRenderInfo;
  combat: CombatSnapshot;
}

export interface EngineStatus {
  phase: 'initializing' | 'ready' | 'unsupported' | 'error';
  message?: string;
}
