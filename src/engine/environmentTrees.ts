import * as THREE from 'three/webgpu';
import type { BiomeConfig } from '../types/arena';
import type { InstancedTreeLayer } from './environmentDestruction';
import type { TreePlacement } from './environmentProps';
import {
  createSmallMagicOakGeometries,
  createSmallMagicPineGeometries,
  OAK_BASE_HEIGHT,
  PINE_BASE_HEIGHT,
} from './environmentTreeGeos';
import {
  createOakLeafClusterTexture,
  createPineFrondTexture,
  createSmallMagicBarkMaterial,
  createSmallMagicFoliageMaterial,
} from './environmentTreeTextures';
import { getTerrainHeight, isInLake } from './terrainField';

export interface TreeSpeciesGroup {
  placements: TreePlacement[];
  baseHeight: number;
  layers: InstancedTreeLayer[];
}

export interface SmallMagicForestResult {
  groups: TreeSpeciesGroup[];
  totalTrees: number;
}

function createInstancedSpecies(
  placements: TreePlacement[],
  baseHeight: number,
  trunkGeo: THREE.BufferGeometry,
  foliageGeo: THREE.BufferGeometry,
  trunkMat: THREE.MeshStandardNodeMaterial,
  foliageMat: THREE.MeshStandardNodeMaterial,
  tintPalette: readonly THREE.Color[],
  rand: () => number,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): TreeSpeciesGroup {
  const count = placements.length;
  const tintData = new Float32Array(count * 3);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const foliage = new THREE.InstancedMesh(foliageGeo, foliageMat, count);
  trunks.castShadow = true;
  trunks.receiveShadow = true;
  foliage.castShadow = true;
  // Smooth Crown AO handles velvety canopy shading without intersecting-card shadow acne!
  foliage.receiveShadow = false;

  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler();

  for (let i = 0; i < count; i++) {
    const p = placements[i];
    const sy = p.height / baseHeight;
    const sxz = sy * p.widthScale;
    pos.set(p.x, p.y - 0.35, p.z);
    euler.set(p.rotX, p.rotY, p.rotZ);
    quat.setFromEuler(euler);
    scale.set(sxz, sy, sxz);
    mat.compose(pos, quat, scale);
    trunks.setMatrixAt(i, mat);
    foliage.setMatrixAt(i, mat);

    const tint = tintPalette[Math.floor(rand() * tintPalette.length)];
    tintData[i * 3] = tint.r;
    tintData[i * 3 + 1] = tint.g;
    tintData[i * 3 + 2] = tint.b;
  }

  foliageGeo.setAttribute('aTreeTint', new THREE.InstancedBufferAttribute(tintData, 3));
  trunks.instanceMatrix.needsUpdate = true;
  foliage.instanceMatrix.needsUpdate = true;

  root.add(trunks, foliage);
  disposables.push(trunkGeo, foliageGeo, trunkMat, foliageMat);

  const unitScale = 1.0 / baseHeight;
  const normMatrix = new THREE.Matrix4().makeScale(unitScale, unitScale, unitScale);
  return {
    placements,
    baseHeight,
    layers: [
      { mesh: trunks, normMatrix },
      { mesh: foliage, normMatrix },
    ],
  };
}

/**
 * Builds the Small-Magic style mixed Broadleaf Oak + Tall Stylized Conifer Pine forest
 * in 4 GPU InstancedMesh draw calls with full destruction & Chrono Rewind support.
 */
export function buildSmallMagicForest(
  biome: BiomeConfig,
  rand: () => number,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): SmallMagicForestResult {
  const totalCount = biome.treeCount;
  const ruinSites = [
    [-86, -84],
    [8, -124],
    [-116, 26],
  ] as const;

  const oakPlacements: TreePlacement[] = [];
  const pinePlacements: TreePlacement[] = [];

  // Hand-picked hero foreground framing spots (keeps central courtyard, Windmill (-48,-28), spawn & Lake vista clear!)
  const heroSpecs: Array<{ x: number; z: number; kind: 'oak' | 'pine'; height: number; width: number }> = [
    { x: -34, z: -38, kind: 'oak', height: 13.6, width: 1.08 },
    { x: -64, z: -38, kind: 'pine', height: 21.8, width: 1.04 },
    { x: -42, z: 12, kind: 'oak', height: 12.8, width: 1.06 },
    { x: 36, z: 22, kind: 'oak', height: 13.6, width: 1.1 },
    { x: 48, z: 14, kind: 'pine', height: 22.0, width: 1.02 },
    { x: 24, z: -48, kind: 'oak', height: 13.4, width: 1.06 },
    { x: -16, z: -50, kind: 'pine', height: 21.8, width: 1.02 },
    { x: 64, z: -12, kind: 'oak', height: 13.0, width: 1.12 },
  ];

  for (const h of heroSpecs) {
    if (isInLake(h.x, h.z, 0.14)) continue;
    const gy = getTerrainHeight(h.x, h.z);
    if (gy < 0.0) continue;
    const rec: TreePlacement = {
      x: h.x,
      y: gy,
      z: h.z,
      rotX: (rand() - 0.5) * 0.04,
      rotY: rand() * Math.PI * 2,
      rotZ: (rand() - 0.5) * 0.04,
      height: h.height,
      widthScale: h.width,
    };
    if (h.kind === 'oak') oakPlacements.push(rec);
    else pinePlacements.push(rec);
  }

  const remaining = Math.max(0, totalCount - (oakPlacements.length + pinePlacements.length));
  for (let i = 0; i < remaining; i++) {
    let x = 0;
    let z = 0;
    let gy = 0;
    let valid = false;
    const isInner = i < 22;

    for (let attempt = 0; attempt < 14; attempt++) {
      const baseAngle = (i / Math.max(1, remaining)) * Math.PI * 2 + (rand() - 0.5) * 0.3 + attempt * 0.41;
      const dist = isInner ? 44 + rand() * 24 : 70 + rand() * 94;
      x = Math.cos(baseAngle) * dist;
      z = Math.sin(baseAngle) * dist;
      if (isInLake(x, z, 0.18)) continue;
      if (Math.hypot(x + 48, z + 28) < 13.5) continue; // Keep clear vista around the Storybook Windmill!
      if (Math.abs(x) < 22 && z > 12 && z < 50) continue; // Keep behind-spawn camera sightline 100% clear!
      if (isInner && x > 22 && z < 8 && z > -46) continue;
      if (ruinSites.some(([rx, rz]) => Math.hypot(x - rx, z - rz) < 12.5)) continue;
      gy = getTerrainHeight(x, z);
      if (gy < 0.0) continue;
      valid = true;
      break;
    }
    if (!valid) continue;

    const distFromCenter = Math.hypot(x, z);
    const isPine = gy > 4.2 ? rand() < 0.64 : distFromCenter > 78 ? rand() < 0.48 : rand() < 0.32;
    const isHero = i % 8 === 1;
    const height = isPine
      ? isHero ? 21.5 + rand() * 5.0 : 14.5 + rand() * 6.5
      : isHero ? 14.2 + rand() * 3.2 : 10.2 + rand() * 3.8;
    const widthScale = isPine ? 0.88 + rand() * 0.24 : 0.96 + rand() * 0.26;

    const rec: TreePlacement = {
      x,
      y: gy,
      z,
      rotX: (rand() - 0.5) * 0.05,
      rotY: rand() * Math.PI * 2,
      rotZ: (rand() - 0.5) * 0.05,
      height,
      widthScale,
    };
    if (isPine) pinePlacements.push(rec);
    else oakPlacements.push(rec);
  }

  const oakTex = createOakLeafClusterTexture();
  const pineTex = createPineFrondTexture();
  disposables.push(oakTex, pineTex);

  const oakTints =
    biome.id === 'SEC_01'
      ? [
          new THREE.Color('#ffffff'),
          new THREE.Color('#f4fba8'),
          new THREE.Color('#dcf5b8'),
          new THREE.Color('#ebf29e'),
          new THREE.Color('#c8ecc0'),
        ]
      : [new THREE.Color('#ffffff'), new THREE.Color('#f0dce0')];
  const pineTints =
    biome.id === 'SEC_01'
      ? [
          new THREE.Color('#ffffff'),
          new THREE.Color('#e2f5e6'),
          new THREE.Color('#d2ecd8'),
          new THREE.Color('#eef7d4'),
        ]
      : [new THREE.Color('#ffffff'), new THREE.Color('#e0d8f5')];

  const groups: TreeSpeciesGroup[] = [];
  if (oakPlacements.length > 0) {
    const { trunkGeo, foliageGeo } = createSmallMagicOakGeometries();
    const trunkMat = createSmallMagicBarkMaterial(biome, false);
    const foliageMat = createSmallMagicFoliageMaterial(biome, 'oak', oakTex);
    groups.push(
      createInstancedSpecies(
        oakPlacements,
        OAK_BASE_HEIGHT,
        trunkGeo,
        foliageGeo,
        trunkMat,
        foliageMat,
        oakTints,
        rand,
        root,
        disposables,
      ),
    );
  }

  if (pinePlacements.length > 0) {
    const { trunkGeo, foliageGeo } = createSmallMagicPineGeometries();
    const trunkMat = createSmallMagicBarkMaterial(biome, true);
    const foliageMat = createSmallMagicFoliageMaterial(biome, 'pine', pineTex);
    groups.push(
      createInstancedSpecies(
        pinePlacements,
        PINE_BASE_HEIGHT,
        trunkGeo,
        foliageGeo,
        trunkMat,
        foliageMat,
        pineTints,
        rand,
        root,
        disposables,
      ),
    );
  }

  return {
    groups,
    totalTrees: oakPlacements.length + pinePlacements.length,
  };
}
