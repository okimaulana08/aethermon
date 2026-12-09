import * as THREE from 'three/webgpu';
import type { BiomeConfig, ElementType } from '../types/arena';
import type { TowerObstacle } from '../types/combat';
import type { AssetManager } from './AssetManager';
import { ARENA_CONSTANTS } from './biomes';
import { getSectorTowerObstacles } from './combat/arenaTowers';
import { AmbientLifeController } from './environmentAmbientLife';
import { DestructibleEnvironmentController } from './environmentDestruction';
import { TerrainShatterRig } from './environmentTerrainShatter';
import { createGrassClumpGeometry } from './environmentGeometry';
import {
  buildAetherWaterfalls,
  buildCliffBoulders,
  buildFloatingIslets,
  buildStylizedClouds,
  buildWildflowerMeadow,
  createScorchDecalPool,
  createSeededRandom,
  ELEMENT_CRACK_COLORS,
  type DriftingCloudRecord,
  type FloatingIsletRecord,
  type ScorchDecalSlot,
} from './environmentProps';
import { buildSmallMagicForest } from './environmentTrees';
import {
  buildDistantMountainRanges,
  buildStorybookWindmill,
  type AnimatedWindmillRecord,
} from './environmentLandmarks';
import { buildLakeAndLandmarks, buildSculptedIslandTerrain } from './environmentWater';
import {
  createForcefieldMaterial,
  createReactiveGrassMaterial,
  type ForcefieldShaderBundle,
  type GrassShaderBundle,
} from './shaders/environmentShaders';
import { getTerrainHeight, isInLake, isValidMeadowSpot } from './terrainField';

interface MoteRecord {
  x: number;
  y: number;
  z: number;
  speed: number;
  phase: number;
  scale: number;
}

export class EnvironmentBuilder {
  public readonly root = new THREE.Group();

  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly destruction = new DestructibleEnvironmentController();
  private readonly ambientLife = new AmbientLifeController();
  private readonly terrainShatter = new TerrainShatterRig();
  private islets: FloatingIsletRecord[] = [];
  private clouds: DriftingCloudRecord[] = [];
  private windmills: AnimatedWindmillRecord[] = [];
  private decalSlots: ScorchDecalSlot[] = [];
  private readonly motes: MoteRecord[] = [];
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler();

  private grassBundle: GrassShaderBundle | null = null;
  private forcefieldBundle: ForcefieldShaderBundle | null = null;
  private moteMesh: THREE.InstancedMesh | null = null;

  private decalCursor = 0;
  private shockActive = false;
  private shockRadius = 0;
  private shockMaxRadius = 42;
  private grassCount = 0;
  private treeCount = 0;

  constructor(_assets?: AssetManager) {
    // Small-Magic procedural Oak & Pine forest needs zero external GLB props.
  }

  public build(biome: BiomeConfig): void {
    this.dispose();
    this.root.name = `Biome_${biome.id}`;

    const seed = biome.id === 'SEC_01' ? 101 : biome.id === 'SEC_02' ? 202 : 303;
    const rand = createSeededRandom(seed);

    buildSculptedIslandTerrain(biome, this.root, this.disposables);
    buildLakeAndLandmarks(biome, rand, this.root, this.disposables);
    this.ambientLife.build(biome, rand, this.root, this.disposables);
    this.buildReactiveMeadow(biome, rand);
    buildWildflowerMeadow(biome, rand, this.root, this.disposables);
    const forest = buildSmallMagicForest(biome, rand, this.root, this.disposables);
    this.treeCount = forest.totalTrees;
    this.destruction.initTreeGroups(forest.groups);
    buildCliffBoulders(biome, rand, this.root, this.disposables);
    buildAetherWaterfalls(biome, this.root, this.disposables);
    this.windmills = buildStorybookWindmill(biome, this.root, this.disposables);
    buildDistantMountainRanges(biome, this.root, this.disposables);
    this.islets = buildFloatingIslets(biome, rand, this.root, this.disposables);
    this.clouds = buildStylizedClouds(biome, rand, this.root, this.disposables);
    this.decalSlots = createScorchDecalPool(biome, this.root, this.disposables);
    this.destruction.initCraterPool(this.root, this.disposables);
    this.terrainShatter.init(biome, this.root, this.disposables);
    this.buildForcefieldCage(biome);
    this.buildAmbientMotes(biome, rand);
  }

  public triggerShockwave(
    origin: THREE.Vector3,
    element: ElementType,
    radius = 34,
    scaleMult = 1.0,
    onTreeToppled?: (treePos: THREE.Vector3) => void,
  ): number {
    if (this.grassBundle) {
      this.grassBundle.uShockOrigin.value.set(origin.x, 0, origin.z);
      this.grassBundle.uShockRadius.value = 0.5;
      this.grassBundle.uShockStrength.value = Math.min(1.6, 0.9 + scaleMult * 0.35);
    }
    this.shockActive = true;
    this.shockRadius = 0.5;
    this.shockMaxRadius = Math.max(radius, 22 * scaleMult);
    const craterDiameter = Math.min(22, Math.max(6.5, (7.5 + Math.random() * 3.0) * scaleMult));
    this.spawnScorchDecal(origin.x, origin.z, element, craterDiameter);
    this.destruction.spawnCraterRim(origin.x, origin.z, element, craterDiameter * 0.95);
    this.terrainShatter.shatterGround(origin, element, radius, scaleMult);
    return this.destruction.blastTrees(origin, Math.max(10, radius * 0.85), onTreeToppled);
  }

  public spawnScorchDecal(x: number, z: number, element: ElementType, diameter = 11): void {
    if (this.decalSlots.length === 0) return;

    const r = Math.hypot(x, z);
    const maxR = ARENA_CONSTANTS.ISLAND_RADIUS - diameter * 0.6;
    const clampedX = r > maxR ? (x / r) * maxR : x;
    const clampedZ = r > maxR ? (z / r) * maxR : z;
    if (isInLake(clampedX, clampedZ, 0.05)) return;

    const slot = this.decalSlots[this.decalCursor % this.decalSlots.length];
    this.decalCursor = (this.decalCursor + 1) % this.decalSlots.length;

    slot.active = true;
    slot.rewinding = false;
    slot.age = 0;
    slot.bundle.uAge.value = 0;
    slot.bundle.uCrackColor.value.set(ELEMENT_CRACK_COLORS[element]);
    const gy = getTerrainHeight(clampedX, clampedZ);
    slot.mesh.position.set(clampedX, gy + 0.07 + (this.decalCursor % 6) * 0.004, clampedZ);
    slot.mesh.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
    slot.mesh.scale.set(diameter, diameter, 1);
    slot.mesh.visible = true;
  }

  public rewindAllDecals(): void {
    for (const slot of this.decalSlots) if (slot.active) slot.rewinding = true;
    this.destruction.rewindAll();
    this.terrainShatter.rewindAll();
  }

  public update(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    if (this.grassBundle) {
      this.grassBundle.uPlayerPos.value.copy(playerPos);
      if (this.shockActive) {
        this.shockRadius += dt * 44;
        const progress = Math.min(1, this.shockRadius / this.shockMaxRadius);
        this.grassBundle.uShockRadius.value = this.shockRadius;
        this.grassBundle.uShockStrength.value = Math.max(0, 1 - progress);
        if (progress >= 1) {
          this.shockActive = false;
          this.grassBundle.uShockStrength.value = 0;
        }
      }
    }

    if (this.forcefieldBundle) {
      this.forcefieldBundle.uPlayerPos.value.copy(playerPos);
    }

    for (const islet of this.islets) {
      islet.group.position.y = islet.baseY + Math.sin(elapsed * 0.72 + islet.phase) * islet.bobAmp;
      islet.group.rotation.y += dt * islet.rotSpeed;
    }

    for (const w of this.windmills) {
      w.rotor.rotation.z -= dt * w.speed;
    }

    for (const c of this.clouds) {
      c.angle += dt * c.orbitSpeed;
      const cy = c.baseY + Math.sin(elapsed * 0.35 + c.bobPhase) * 1.4;
      c.group.position.set(Math.cos(c.angle) * c.dist, cy, Math.sin(c.angle) * c.dist);
      c.group.lookAt(0, cy * 0.5, 0);
    }

    for (const slot of this.decalSlots) {
      if (!slot.active) continue;
      if (slot.rewinding) {
        slot.age += dt * (ARENA_CONSTANTS.DECAL_LIFETIME_SEC / 0.85);
        slot.mesh.scale.multiplyScalar(Math.max(0.84, 1 - dt * 2.2));
      } else {
        slot.age += dt;
      }

      if (slot.age >= ARENA_CONSTANTS.DECAL_LIFETIME_SEC) {
        slot.active = false;
        slot.rewinding = false;
        slot.mesh.visible = false;
        slot.bundle.uAge.value = ARENA_CONSTANTS.DECAL_LIFETIME_SEC;
      } else {
        slot.bundle.uAge.value = slot.age;
      }
    }

    if (this.moteMesh) {
      for (let i = 0; i < this.motes.length; i++) {
        const m = this.motes[i];
        m.y += dt * m.speed;
        if (m.y > ARENA_CONSTANTS.MAX_ALTITUDE - 2) m.y = 1.5;

        this.tmpPos.set(
          m.x + Math.sin(elapsed * 0.85 + m.phase) * 1.6,
          m.y,
          m.z + Math.cos(elapsed * 0.72 + m.phase) * 1.6,
        );
        this.tmpEuler.set(elapsed + m.phase, elapsed * 0.7 + m.phase, elapsed * 0.4);
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpScale.setScalar(m.scale);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.moteMesh.setMatrixAt(i, this.tmpMat);
      }
      this.moteMesh.instanceMatrix.needsUpdate = true;
    }
    this.destruction.update(dt);
    this.terrainShatter.update(dt);
    this.ambientLife.update(dt, elapsed);
  }

  public getTreeObstacles(): readonly TowerObstacle[] {
    return this.destruction.getActiveObstacles();
  }

  public getStats(): { grassCount: number; treeCount: number; isletCount: number; activeDecals: number } {
    let activeDecals = 0;
    for (const slot of this.decalSlots) if (slot.active) activeDecals++;
    return { grassCount: this.grassCount, treeCount: this.treeCount, isletCount: this.islets.length, activeDecals };
  }

  public dispose(): void {
    for (const item of this.disposables) item.dispose();
    this.disposables.length = 0;
    this.islets = []; this.clouds = []; this.windmills = []; this.decalSlots = [];
    this.destruction.clear(); this.terrainShatter.clear(); this.ambientLife.clear(); this.motes.length = 0;
    this.grassBundle = null; this.forcefieldBundle = null; this.moteMesh = null;
    this.shockActive = false; this.grassCount = 0; this.treeCount = 0;
    this.root.clear();
  }

  private buildReactiveMeadow(biome: BiomeConfig, rand: () => number): void {
    const count = biome.grassCount;
    const clumpGeo = createGrassClumpGeometry(biome.id);
    const bladeInfoData = new Float32Array(count * 4);
    const bundle = createReactiveGrassMaterial(biome);
    this.grassBundle = bundle;

    const mesh = new THREE.InstancedMesh(clumpGeo, bundle.material, count);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;

    const obstacles = getSectorTowerObstacles(biome.id);
    const isSanctuary = biome.id === 'SEC_01';
    const maxR = 148.0;
    const minR = 19.2;
    let placed = 0;
    let guard = 0;
    const maxAttempts = count * 8;
    while (placed < count && guard < maxAttempts) {
      guard++;
      const angle = rand() * Math.PI * 2;
      // Pack 68% densely across the playable meadow & lake shore (19..92m) for an unbroken velvety carpet, 32% lushly over hills!
      const isInnerCarpet = placed < count * 0.68;
      const dist = isInnerCarpet
        ? minR + Math.sqrt(rand()) * (92.0 - minR)
        : 88.0 + Math.sqrt(rand()) * (maxR - 88.0);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const check = isValidMeadowSpot(x, z, isSanctuary, obstacles);
      if (!check.valid) continue;

      // Cohesive wind-swept meadow flow with slight organic swirl so blades align smoothly like Small Magic!
      const rotY = Math.sin(x * 0.035 + z * 0.025) * 0.55 + (rand() - 0.5) * 0.65;
      bladeInfoData[placed * 4] = x;
      bladeInfoData[placed * 4 + 1] = z;
      bladeInfoData[placed * 4 + 2] = rotY;
      bladeInfoData[placed * 4 + 3] = rand();

      this.tmpPos.set(x, check.y - 0.08, z);
      this.tmpEuler.set(0, rotY, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      const distBoost = isInnerCarpet ? 1.0 : 1.38;
      const scaleW = (1.05 + rand() * 0.55) * distBoost;
      const scaleH = (0.95 + rand() * 0.65) * (isInnerCarpet ? 1.0 : 1.15);
      this.tmpScale.set(scaleW, scaleH, scaleW);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      mesh.setMatrixAt(placed, this.tmpMat);
      placed++;
    }
    mesh.count = placed;
    this.grassCount = placed;
    clumpGeo.setAttribute('aBladeInfo', new THREE.InstancedBufferAttribute(bladeInfoData, 4));
    mesh.instanceMatrix.needsUpdate = true;
    this.root.add(mesh);
    this.disposables.push(clumpGeo, bundle.material);
  }

  private buildForcefieldCage(biome: BiomeConfig): void {
    const height = ARENA_CONSTANTS.MAX_ALTITUDE;
    const cageGeo = new THREE.CylinderGeometry(ARENA_CONSTANTS.CAGE_RADIUS + 0.3, ARENA_CONSTANTS.CAGE_RADIUS + 0.3, height, 48, 1, true);
    const bundle = createForcefieldMaterial(biome.forcefieldColor);
    this.forcefieldBundle = bundle;
    const cageMesh = new THREE.Mesh(cageGeo, bundle.material);
    cageMesh.position.y = height / 2; cageMesh.renderOrder = 4;
    this.root.add(cageMesh);
    this.disposables.push(cageGeo, bundle.material);
  }

  private buildAmbientMotes(biome: BiomeConfig, rand: () => number): void {
    const count = 130;
    const moteGeo = new THREE.PlaneGeometry(0.28, 0.18);
    const moteMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(biome.moteColor).multiplyScalar(1.18), side: THREE.DoubleSide, transparent: true, opacity: 0.82 });
    const mesh = new THREE.InstancedMesh(moteGeo, moteMat, count);
    mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      const angle = rand() * Math.PI * 2;
      const dist = 10 + rand() * 145;
      this.motes.push({ x: Math.cos(angle) * dist, y: 2 + rand() * (ARENA_CONSTANTS.MAX_ALTITUDE - 4), z: Math.sin(angle) * dist, speed: 0.55 + rand() * 1.1, phase: rand() * Math.PI * 2, scale: 0.75 + rand() * 0.95 });
    }
    this.moteMesh = mesh;
    this.root.add(mesh);
    this.disposables.push(moteGeo, moteMat);
  }
}
