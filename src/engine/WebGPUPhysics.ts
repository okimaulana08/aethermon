import * as THREE from 'three/webgpu';
import { World } from 'three-avbd';
import { B_ANGVEL, B_POS, B_ROT, B_SIZE, BODY_FLOATS } from 'three-avbd/advanced';
import type { BiomeConfig, ElementType } from '../types/arena';
import type {
  BiomeVoxelBlueprint, ForceFieldDescriptor, IPhysicsWorld,
  PhysicsBackendName, PhysicsEventCallbacks, PhysicsStats,
} from '../types/physics';
import { createVoxelBlockMesh, type VoxelBlockMeshBundle } from './physics/blockShaders';
import { GpuForceKernel } from './physics/gpuForceKernel';
import { SynchroOrbSystem } from './physics/SynchroOrbSystem';
import { generateBiomeVoxels } from './physics/voxelStructures';
import type { VfxParticleEngine } from './vfx/VfxParticleEngine';

const REWIND_DURATION_SEC = 0.9;
const MAX_WORLD_BODIES = 4600;
const MAX_CHAIN_BLASTS_PER_WAVE = 3;

interface SustainedForceField {
  desc: ForceFieldDescriptor;
  elapsed: number;
  duration: number;
  detonateOnEnd: boolean;
}

interface PendingChainBlast {
  origin: THREE.Vector3;
  element: ElementType;
  delay: number;
  depth: number;
}

interface ExplosiveCoreEntry {
  pos: THREE.Vector3;
  detonated: boolean;
}

interface RendererBackendInternal {
  device?: GPUDevice;
  createStorageAttribute: (attr: THREE.StorageInstancedBufferAttribute) => void;
  get: (obj: unknown) => { buffer?: GPUBuffer };
}

export class WebGPUPhysics implements IPhysicsWorld {
  public readonly root = new THREE.Group();
  public backendName: PhysicsBackendName = 'three-avbd';

  private readonly renderer: THREE.WebGPURenderer;
  private readonly callbacks: PhysicsEventCallbacks;
  private readonly orbSystem: SynchroOrbSystem;

  private world: World | null = null;
  private gpuKernel: GpuForceKernel | null = null;
  private meshBundle: VoxelBlockMeshBundle | null = null;
  private currentBiome: BiomeConfig | null = null;
  private currentBlueprint: BiomeVoxelBlueprint | null = null;

  private readonly sustainedFields: SustainedForceField[] = [];
  private readonly pendingChains: PendingChainBlast[] = [];
  private readonly explosiveCores: ExplosiveCoreEntry[] = [];

  private bodyCount = 0;
  private totalBlocks = 0;
  private totalWelds = 0;
  private brokenWelds = 0;
  private rewinding = false;
  private rewindElapsed = 0;
  private rebuildingAfterRewind = false;
  private disposed = false;

  constructor(renderer: THREE.WebGPURenderer, callbacks: PhysicsEventCallbacks = {}, particles: VfxParticleEngine | null = null) {
    this.renderer = renderer;
    this.callbacks = callbacks;
    this.orbSystem = new SynchroOrbSystem(particles);
    this.root.name = 'WebGPUPhysicsRoot';
    this.root.add(this.orbSystem.root);
  }

  public async buildBiomeStructures(biome: BiomeConfig): Promise<void> {
    this.cleanupWorldOnly();
    this.currentBiome = biome;

    const blueprint = generateBiomeVoxels(biome.id);
    this.currentBlueprint = blueprint;
    await this.instantiateFromBlueprint(biome, blueprint);
  }

  public applyForceField(desc: ForceFieldDescriptor): void {
    if (!this.gpuKernel || this.rewinding || this.rebuildingAfterRewind || this.bodyCount <= 1) {
      return;
    }

    const normalizedDesc: ForceFieldDescriptor = {
      ...desc,
      direction: desc.direction ?? [0, 0, -1],
    };

    this.orbSystem.spawnForceVfx(normalizedDesc);

    if (desc.type === 'TornadoLift' || desc.type === 'VortexPull') {
      const duration = desc.duration ?? (desc.type === 'VortexPull' ? 1.6 : 1.8);
      this.sustainedFields.push({
        desc: normalizedDesc,
        elapsed: 0,
        duration,
        detonateOnEnd: desc.type === 'VortexPull',
      });
      this.gpuKernel.applyForceField(normalizedDesc, this.bodyCount, 0.05);
    } else {
      this.gpuKernel.applyForceField(normalizedDesc, this.bodyCount, 1 / 60);
    }

    this.checkExplosiveCoreHits(normalizedDesc, MAX_CHAIN_BLASTS_PER_WAVE, 0);
  }

  public triggerChronoRewind(): void {
    if (!this.gpuKernel || this.rewinding || this.rebuildingAfterRewind || this.bodyCount <= 1) {
      return;
    }
    this.sustainedFields.length = 0;
    this.pendingChains.length = 0;
    this.rewinding = true;
    this.rewindElapsed = 0;
    this.gpuKernel.beginRewind();
  }

  public step(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    if (this.disposed) return;

    this.orbSystem.update(dt, elapsed, playerPos, this.callbacks.onOrbCollected);

    if (this.rebuildingAfterRewind || !this.gpuKernel) return;

    // 1. Chrono-Rewind interpolation (suspends gravity & collisions for 0.9s)
    if (this.rewinding) {
      this.rewindElapsed += dt;
      const t = Math.min(1, this.rewindElapsed / REWIND_DURATION_SEC);
      this.gpuKernel.stepRewind(t, this.bodyCount);

      if (t >= 1) {
        this.rewinding = false;
        this.rebuildingAfterRewind = true;
        void this.restorePristineWorldAfterRewind();
      }
      return;
    }

    // 2. Process delayed Explosive Synchro Core chain explosions
    for (let i = this.pendingChains.length - 1; i >= 0; i--) {
      const chain = this.pendingChains[i];
      chain.delay -= dt;
      if (chain.delay <= 0) {
        this.pendingChains.splice(i, 1);
        const blastDesc: ForceFieldDescriptor = {
          type: 'RadialImpulse',
          origin: [chain.origin.x, chain.origin.y, chain.origin.z],
          radius: 11.0,
          strength: 36.0,
          element: chain.element,
        };
        this.gpuKernel.applyForceField(blastDesc, this.bodyCount, 1 / 60);
        this.orbSystem.spawnOrbBurst(chain.origin, 3);
        this.callbacks.onChainExplosion?.(chain.origin, chain.element);
        if (chain.depth < 1) {
          this.checkExplosiveCoreHits(blastDesc, 2, chain.depth + 1);
        }
      }
    }

    // 3. Apply sustained GPU Force Fields (TornadoLift & VortexPull + End Detonation)
    for (let i = this.sustainedFields.length - 1; i >= 0; i--) {
      const field = this.sustainedFields[i];
      field.elapsed += dt;
      this.gpuKernel.applyForceField(field.desc, this.bodyCount, dt);

      if (field.elapsed >= field.duration) {
        this.sustainedFields.splice(i, 1);
        if (field.detonateOnEnd) {
          const blastOrigin = new THREE.Vector3(...field.desc.origin);
          const detonateDesc: ForceFieldDescriptor = {
            type: 'RadialImpulse',
            origin: field.desc.origin,
            radius: 28.0,
            strength: 60.0,
            element: field.desc.element,
          };
          this.gpuKernel.applyForceField(detonateDesc, this.bodyCount, 1 / 60);
          this.callbacks.onChainExplosion?.(blastOrigin, field.desc.element);
          this.checkExplosiveCoreHits(detonateDesc, 3, 1);
        }
      }
    }

    // 4. Advance Pure WebGPU Solver (three-avbd primary or WGSL compute fallback)
    if (this.world) {
      this.world.update(dt);
    } else if (this.currentBiome) {
      this.gpuKernel.stepFallback(dt, this.currentBiome.gravity, this.bodyCount);
    }
  }

  public getStats(): PhysicsStats {
    return {
      backend: this.backendName,
      totalBlocks: this.totalBlocks,
      totalWelds: this.totalWelds,
      brokenWelds: this.brokenWelds,
      activeForceFields: this.sustainedFields.length,
      rewinding: this.rewinding,
      rewindProgress: this.rewinding
        ? Number(Math.min(1, this.rewindElapsed / REWIND_DURATION_SEC).toFixed(2))
        : 0,
      activeOrbs: this.orbSystem.getActiveOrbCount(),
      synchroEnergy: this.orbSystem.getSynchroEnergy(),
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.cleanupWorldOnly();
    this.orbSystem.dispose();
    this.root.clear();
  }

  private async instantiateFromBlueprint(
    biome: BiomeConfig,
    blueprint: BiomeVoxelBlueprint,
  ): Promise<void> {
    const backend = this.renderer.backend as unknown as RendererBackendInternal;
    const device = backend.device;
    if (!device) {
      throw new Error('WebGPUPhysics requires an initialized WebGPU device.');
    }

    const blockCount = blueprint.blocks.length;
    const maxBodies = Math.max(MAX_WORLD_BODIES, blockCount + 64);

    // Prepare static visual metadata & GPU stress buffer
    const metaData = new Float32Array(maxBodies * 4);
    const tmpColor = new THREE.Color();
    this.explosiveCores.length = 0;

    for (let i = 0; i < blockCount; i++) {
      const b = blueprint.blocks[i];
      const slot = i + 1;
      tmpColor.set(b.colorHex);
      const kindCode = b.kind === 'explosive' ? 2.0 : b.kind === 'reinforced' ? 1.0 : 0.0;
      metaData[slot * 4] = tmpColor.r;
      metaData[slot * 4 + 1] = tmpColor.g;
      metaData[slot * 4 + 2] = tmpColor.b;
      metaData[slot * 4 + 3] = kindCode;

      if (b.kind === 'explosive') {
        this.explosiveCores.push({
          pos: new THREE.Vector3(...b.pos),
          detonated: false,
        });
      }
    }

    const stressAttr = new THREE.StorageInstancedBufferAttribute(new Float32Array(maxBodies * 4), 4);
    backend.createStorageAttribute(stressAttr);
    const stressBuffer = backend.get(stressAttr).buffer;
    if (!stressBuffer) {
      throw new Error('Failed to allocate WebGPU stress storage buffer.');
    }

    let bodyAttr: THREE.StorageInstancedBufferAttribute;
    let bodyBuffer: GPUBuffer;

    try {
      const world = await World.create({
        renderer: this.renderer,
        maxBodies,
        gravity: [0, biome.gravity, 0],
        dt: 1 / 60,
        iterations: 4,
      });

      const groundHandle = world.addBox({ size: [160, 4, 160], position: [0, -2, 0], fixed: true, friction: 0.78 });
      const bodyHandles = [];
      for (let i = 0; i < blockCount; i++) {
        const b = blueprint.blocks[i];
        const density = b.kind === 'reinforced' ? 1.85 : b.kind === 'explosive' ? 1.15 : 1.0;
        const handle = world.addBox({ size: b.size, position: b.pos, rotation: b.rot, density, friction: 0.72 });
        bodyHandles.push(handle);
        if (b.groundAnchored && groundHandle && handle) {
          world.addJoint(groundHandle, handle, {
            type: 'fixed', anchorA: [b.pos[0], 2.0, b.pos[2]], anchorB: [0, -b.size[1] * 0.5, 0],
            rest: 'current', breakForce: 18500, breakOnPull: true,
          });
        }
      }
      for (const w of blueprint.welds) {
        const bodyA = bodyHandles[w.a];
        const bodyB = bodyHandles[w.b];
        if (bodyA && bodyB) {
          world.addJoint(bodyA, bodyB, {
            type: 'fixed', anchorA: w.anchorA, anchorB: w.anchorB,
            rest: 'current', breakForce: w.breakForce, breakOnPull: true,
            yieldForce: w.breakForce * 0.85, breakBend: 0.14,
          });
        }
      }

      world.readbackEvery = 15;
      world.onBreak(() => {
        this.brokenWelds++;
      });

      // Flush initial bodies & joints directly onto GPU bodyBuffer
      world.step();

      if (!world.bodyAttribute) {
        throw new Error('three-avbd did not expose bodyAttribute');
      }

      this.world = world;
      this.backendName = 'three-avbd';
      bodyAttr = world.bodyAttribute;
      bodyBuffer = world.solver.bodyBuffer;
    } catch {
      // Section 6.A: Built-in Pure WebGPU WGSL Compute Fallback (zero CPU physics)
      const fallbackData = new Float32Array(maxBodies * BODY_FLOATS);
      for (let i = 0; i < blockCount; i++) {
        const b = blueprint.blocks[i];
        const off = (i + 1) * BODY_FLOATS;
        fallbackData[off + B_POS] = b.pos[0];
        fallbackData[off + B_POS + 1] = b.pos[1];
        fallbackData[off + B_POS + 2] = b.pos[2];
        fallbackData[off + B_POS + 3] = 0.65;
        const r = b.rot ?? [0, 0, 0, 1];
        fallbackData[off + B_ROT] = r[0]; fallbackData[off + B_ROT + 1] = r[1];
        fallbackData[off + B_ROT + 2] = r[2]; fallbackData[off + B_ROT + 3] = r[3];
        fallbackData[off + B_SIZE] = b.size[0];
        fallbackData[off + B_SIZE + 1] = b.size[1];
        fallbackData[off + B_SIZE + 2] = b.size[2];
        fallbackData[off + B_SIZE + 3] = 1.0;
        fallbackData[off + B_ANGVEL + 3] = 0.0;
      }

      const attr = new THREE.StorageInstancedBufferAttribute(fallbackData, 4);
      backend.createStorageAttribute(attr);
      const buf = backend.get(attr).buffer;
      if (!buf) {
        throw new Error('Failed to allocate WGSL fallback body buffer.');
      }

      this.world = null;
      this.backendName = 'wgsl-compute';
      bodyAttr = attr;
      bodyBuffer = buf;
    }

    this.bodyCount = blockCount + 1;
    this.totalBlocks = blockCount;
    this.totalWelds = blueprint.welds.length;
    this.brokenWelds = 0;

    this.gpuKernel = new GpuForceKernel(device, bodyBuffer, stressBuffer, maxBodies);
    this.gpuKernel.captureHomeState();

    this.meshBundle = createVoxelBlockMesh(bodyAttr, maxBodies, blockCount, metaData, stressAttr);
    this.root.add(this.meshBundle.mesh);
  }

  private async restorePristineWorldAfterRewind(): Promise<void> {
    if (this.disposed || !this.currentBiome || !this.currentBlueprint) {
      this.rebuildingAfterRewind = false;
      return;
    }
    const biome = this.currentBiome;
    const blueprint = this.currentBlueprint;
    this.cleanupWorldOnly();
    await this.instantiateFromBlueprint(biome, blueprint);
    this.rebuildingAfterRewind = false;
    this.callbacks.onRewindComplete?.();
  }

  private checkExplosiveCoreHits(
    desc: ForceFieldDescriptor,
    maxTriggers: number,
    depth: number,
  ): void {
    const origin = new THREE.Vector3(...desc.origin);
    const dir = new THREE.Vector3(...(desc.direction ?? [0, 0, -1])).normalize();
    const toCore = new THREE.Vector3();
    let triggered = 0;

    for (const core of this.explosiveCores) {
      if (core.detonated) continue;
      if (triggered >= maxTriggers) break;

      toCore.subVectors(core.pos, origin);
      let hit = false;

      if (desc.type === 'DirectionalBeam' || desc.type === 'TunnelCleave') {
        const maxRange = desc.type === 'DirectionalBeam' ? 82 : 28;
        const along = toCore.dot(dir);
        if (along > -1 && along < maxRange) {
          const perpSq = toCore.lengthSq() - along * along;
          hit = perpSq < (desc.radius + 1.4) * (desc.radius + 1.4);
        }
      } else {
        hit = toCore.length() < desc.radius + 1.2;
      }

      if (hit) {
        core.detonated = true;
        triggered++;
        this.pendingChains.push({
          origin: core.pos.clone(),
          element: desc.element,
          delay: 0.08 + triggered * 0.055,
          depth,
        });
      }
    }
  }

  private cleanupWorldOnly(): void {
    this.sustainedFields.length = 0;
    this.pendingChains.length = 0;
    this.rewinding = false;
    this.rewindElapsed = 0;

    if (this.meshBundle) {
      this.root.remove(this.meshBundle.mesh);
      this.meshBundle.geometry.dispose();
      this.meshBundle.material.dispose();
      this.meshBundle = null;
    }
    this.gpuKernel?.destroy();
    this.gpuKernel = null;

    this.world?.destroy();
    this.world = null;
    this.bodyCount = 0;
  }
}
