import type * as THREE from 'three/webgpu';
import type { BiomeConfig, ElementType } from './arena';

export type BlockKind = 'standard' | 'reinforced' | 'explosive';

export type ForceFieldType =
  | 'RadialImpulse'
  | 'DirectionalBeam'
  | 'TunnelCleave'
  | 'TornadoLift'
  | 'VortexPull';

export type PhysicsBackendName = 'three-avbd' | 'wgsl-compute';

export interface ForceFieldDescriptor {
  type: ForceFieldType;
  origin: [number, number, number];
  direction?: [number, number, number];
  radius: number;
  strength: number;
  lift?: number;
  spin?: number;
  duration?: number;
  element: ElementType;
}

export interface VoxelBlueprintBlock {
  pos: [number, number, number];
  size: [number, number, number];
  rot?: [number, number, number, number];
  groundAnchored?: boolean;
  kind: BlockKind;
  colorHex: string;
}

export interface VoxelBlueprintWeld {
  a: number;
  b: number;
  anchorA: [number, number, number];
  anchorB: [number, number, number];
  breakForce: number;
}

export interface BiomeVoxelBlueprint {
  blocks: VoxelBlueprintBlock[];
  welds: VoxelBlueprintWeld[];
  explosiveIndices: number[];
}

export interface PhysicsStats {
  backend: PhysicsBackendName;
  totalBlocks: number;
  totalWelds: number;
  brokenWelds: number;
  activeForceFields: number;
  rewinding: boolean;
  rewindProgress: number;
  activeOrbs: number;
  synchroEnergy: number;
}

export interface PhysicsEventCallbacks {
  onChainExplosion?: (origin: THREE.Vector3, element: ElementType) => void;
  onOrbCollected?: (pos: THREE.Vector3, synchroEnergy: number) => void;
  onRewindComplete?: () => void;
}

/**
 * Pure WebGPU Physics World contract (Blueprint Section 6.A).
 * Implemented by three-avbd primary backend + built-in WGSL compute fallback.
 */
export interface IPhysicsWorld {
  readonly root: THREE.Group;
  readonly backendName: PhysicsBackendName;
  buildBiomeStructures(biome: BiomeConfig): Promise<void>;
  applyForceField(desc: ForceFieldDescriptor): void;
  triggerChronoRewind(): void;
  step(dt: number, elapsed: number, playerPos: THREE.Vector3): void;
  getStats(): PhysicsStats;
  dispose(): void;
}
