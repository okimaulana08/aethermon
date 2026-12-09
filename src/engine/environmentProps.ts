import * as THREE from 'three/webgpu';
import type { BiomeConfig, ElementType } from '../types/arena';
import { ARENA_CONSTANTS } from './biomes';
import { getSectorTowerObstacles } from './combat/arenaTowers';
import { buildCourtyardArchBridges, createAngularBoulderGeometry, createMossyRockMaterial } from './environmentDetails';
import { createWildflowerGeometry } from './environmentGeometry';
import { buildEnhancedFloatingIslets } from './environmentIslets';
import {
  createScorchDecalMaterial,
  createVolumetricCloudMaterial,
  createWaterfallMaterial,
  createWaterPoolMaterial,
  type ScorchDecalBundle,
} from './shaders/environmentShaders';
import { getTerrainHeight, isValidMeadowSpot } from './terrainField';

export interface FloatingIsletRecord {
  group: THREE.Group;
  baseY: number;
  phase: number;
  bobAmp: number;
  rotSpeed: number;
}

export interface DriftingCloudRecord {
  group: THREE.Group;
  angle: number;
  dist: number;
  baseY: number;
  orbitSpeed: number;
  bobPhase: number;
}

export interface ScorchDecalSlot {
  mesh: THREE.Mesh;
  bundle: ScorchDecalBundle;
  active: boolean;
  age: number;
  rewinding: boolean;
}

export const ELEMENT_CRACK_COLORS: Record<ElementType, string> = {
  Fire: '#ff6b1a',
  Thunder: '#38bdf8',
  Dark: '#c084fc',
};

export function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Instanced meadow wildflowers (buttercup yellow, sunlit cream, sakura blush) for SEC_01. */
export function buildWildflowerMeadow(
  biome: BiomeConfig,
  rand: () => number,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  if (biome.id !== 'SEC_01') return;

  const count = 2400;
  const flowerGeo = createWildflowerGeometry();
  const flowerMat = new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: 0.55,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.InstancedMesh(flowerGeo, flowerMat, count);
  mesh.frustumCulled = false;

  // Cornflower cobalt blue & crisp daisy white meadow blooms matching Small Magic reference!
  const palette = [
    new THREE.Color('#2563eb'),
    new THREE.Color('#3b82f6'),
    new THREE.Color('#ffffff'),
    new THREE.Color('#fef9c3'),
    new THREE.Color('#60a5fa'),
  ];
  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler();

  const obstacles = getSectorTowerObstacles(biome.id);
  const maxR = 154.0;
  let placed = 0;
  let guard = 0;
  while (placed < count && guard < count * 8) {
    guard++;
    const angle = rand() * Math.PI * 2;
    const dist = 18.4 + Math.sqrt(rand()) * (maxR - 18.4);
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const check = isValidMeadowSpot(x, z, true, obstacles);
    if (!check.valid) continue;
    const s = 0.72 + rand() * 0.78;

    pos.set(x, check.y + 0.01, z);
    euler.set((rand() - 0.5) * 0.2, rand() * Math.PI * 2, (rand() - 0.5) * 0.2);
    quat.setFromEuler(euler);
    scale.set(s, s * (0.85 + rand() * 0.45), s);
    mat.compose(pos, quat, scale);
    mesh.setMatrixAt(placed, mat);
    mesh.setColorAt(placed, palette[Math.floor(rand() * palette.length)]);
    placed++;
  }
  mesh.count = placed;

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  root.add(mesh);
  disposables.push(flowerGeo, flowerMat);
}

/**
 * Grand Soft Volumetric-Style Procedural FBM Cumulus Cloud Banks (ZERO grey low-poly lumps!):
 * Layered soft billboard cloud puffs sweeping across the sky horizon and beneath the sky island.
 */
export function buildStylizedClouds(
  biome: BiomeConfig,
  rand: () => number,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): DriftingCloudRecord[] {
  const puffGeo = new THREE.PlaneGeometry(1, 1);
  const cloudMat = createVolumetricCloudMaterial(biome);
  disposables.push(puffGeo, cloudMat);

  const records: DriftingCloudRecord[] = [];
  const count = 26;
  for (let i = 0; i < count; i++) {
    const group = new THREE.Group();
    const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.22;
    const isLowerSea = i % 2 === 0;
    const dist = isLowerSea ? 220 + rand() * 110 : 255 + rand() * 135;
    const baseY = isLowerSea ? -34 + rand() * 18 : 38 + rand() * 64;
    const baseW = isLowerSea ? 72 + rand() * 48 : 58 + rand() * 54;
    const baseH = baseW * (0.44 + rand() * 0.14);

    // 3 overlapping layered soft FBM billows per cloud bank for rich cumulus depth
    const offsets: Array<[number, number, number, number]> = [
      [0, 0, 0, 1.0],
      [-baseW * 0.26, -baseH * 0.12, -3.5, 0.78],
      [baseW * 0.28, -baseH * 0.08, 3.5, 0.74],
    ];
    for (const [ox, oy, oz, sc] of offsets) {
      const puff = new THREE.Mesh(puffGeo, cloudMat);
      puff.scale.set(baseW * sc, baseH * sc, 1);
      puff.position.set(ox, oy, oz);
      puff.renderOrder = 1;
      group.add(puff);
    }

    group.position.set(Math.cos(angle) * dist, baseY, Math.sin(angle) * dist);
    group.lookAt(0, baseY * 0.5, 0);
    root.add(group);

    records.push({
      group,
      angle,
      dist,
      baseY,
      orbitSpeed: (0.003 + rand() * 0.004) * (i % 3 === 0 ? -1 : 1),
      bobPhase: rand() * Math.PI * 2,
    });
  }
  return records;
}

/** Two glowing Aether / Lava / Cyber energy waterfalls cascading off the island cliffs. */
export function buildAetherWaterfalls(
  biome: BiomeConfig,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const wfColor =
    biome.id === 'SEC_02' ? '#fb923c' : biome.id === 'SEC_03' ? '#c084fc' : '#38bdf8';
  const mat = createWaterfallMaterial(wfColor);
  const fallGeo = new THREE.PlaneGeometry(8.5, 42, 4, 12);
  disposables.push(fallGeo, mat);

  const angles = [-Math.PI * 0.72, -Math.PI * 0.28];
  const r = ARENA_CONSTANTS.ISLAND_RADIUS - 1.2;

  for (const ang of angles) {
    const mesh = new THREE.Mesh(fallGeo, mat);
    mesh.position.set(Math.cos(ang) * r, -20.5, Math.sin(ang) * r);
    mesh.lookAt(Math.cos(ang) * (r + 12), -20.5, Math.sin(ang) * (r + 12));
    mesh.renderOrder = 2;
    root.add(mesh);
  }

  // Glistening Reflective Sanctuary Ring-Pool + 4 Carved Stone Arch Bridges with Glowing Lanterns!
  const waterMat = createWaterPoolMaterial(biome);
  const basinGeo = new THREE.RingGeometry(13.8, 17.6, 48);
  basinGeo.rotateX(-Math.PI / 2);
  const ringPool = new THREE.Mesh(basinGeo, waterMat);
  ringPool.position.y = 0.04;
  ringPool.renderOrder = 1;
  root.add(ringPool);
  disposables.push(basinGeo, waterMat);
  buildCourtyardArchBridges(biome, root, disposables);
}

export function buildCliffBoulders(
  biome: BiomeConfig,
  rand: () => number,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const count = 62;
  const boulderGeo = createAngularBoulderGeometry(2.65);
  const boulderMat = createMossyRockMaterial(biome);
  const boulders = new THREE.InstancedMesh(boulderGeo, boulderMat, count);
  boulders.castShadow = true;
  boulders.receiveShadow = true;

  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler();

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.16;
    const dist = 152 + rand() * 24.0;
    const bx = Math.cos(angle) * dist;
    const bz = Math.sin(angle) * dist;
    const by = getTerrainHeight(bx, bz);
    const sx = 0.95 + rand() * 1.9;
    const sy = 0.72 + rand() * 1.35;
    const sz = 0.95 + rand() * 1.8;

    pos.set(bx, by + sy * 0.45, bz);
    euler.set((rand() - 0.5) * 0.24, rand() * Math.PI * 2, (rand() - 0.5) * 0.24);
    quat.setFromEuler(euler);
    scale.set(sx, sy, sz);
    mat.compose(pos, quat, scale);
    boulders.setMatrixAt(i, mat);
  }

  boulders.instanceMatrix.needsUpdate = true;
  root.add(boulders);
  disposables.push(boulderGeo, boulderMat);
}

export function buildFloatingIslets(
  biome: BiomeConfig,
  rand: () => number,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): FloatingIsletRecord[] {
  return buildEnhancedFloatingIslets(biome, rand, root, disposables);
}

export function createScorchDecalPool(
  biome: BiomeConfig,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): ScorchDecalSlot[] {
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(planeGeo);

  const slots: ScorchDecalSlot[] = [];
  const defaultColor = ELEMENT_CRACK_COLORS[biome.defaultElement];
  for (let i = 0; i < ARENA_CONSTANTS.MAX_DECALS; i++) {
    const bundle = createScorchDecalMaterial(defaultColor);
    const mesh = new THREE.Mesh(planeGeo, bundle.material);
    mesh.visible = false;
    mesh.renderOrder = 2;
    root.add(mesh);
    disposables.push(bundle.material);
    slots.push({
      mesh,
      bundle,
      active: false,
      age: ARENA_CONSTANTS.DECAL_LIFETIME_SEC,
      rewinding: false,
    });
  }
  return slots;
}

export interface TreePlacement {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  height: number;
  widthScale: number;
}
