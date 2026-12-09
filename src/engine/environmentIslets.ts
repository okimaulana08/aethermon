import * as THREE from 'three/webgpu';
import {
  clamp,
  color,
  dot,
  length,
  mix,
  mx_noise_float,
  normalWorld,
  positionWorld,
  smoothstep,
  time,
  uv,
  vec3,
} from 'three/tsl';
import type { BiomeConfig } from '../types/arena';
import { ARENA_CONSTANTS } from './biomes';
import type { FloatingIsletRecord } from './environmentProps';
import { createToonCanopyMaterial, createWaterfallMaterial } from './shaders/environmentShaders';

function createIsletMistMaterial(biome: BiomeConfig): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const p = uv().sub(0.5).mul(2.0);
  const d = length(p);
  const n = mx_noise_float(vec3(p.x.mul(2.6).add(time.mul(0.08)), p.y.mul(2.6), 1.7)).mul(0.32);
  const alpha = smoothstep(0.95, 0.25, d.add(n)).mul(0.52);
  mat.colorNode = color(biome.id === 'SEC_02' ? '#fca5a5' : '#f0f9ff');
  mat.opacityNode = clamp(alpha, 0.0, 0.55);
  return mat;
}

/**
 * Procedural Layered Stratified Cliff + Top-Creeping Moss TSL Shader for Floating Islands:
 * Replaces flat cones with multi-strata rocky cliffs, recessed crevices, and lush biome moss.
 */
function createStratifiedCliffMaterial(biome: BiomeConfig): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.04 });
  const p = positionWorld;

  const strata = mx_noise_float(vec3(p.x.mul(0.18), p.y.mul(0.82), p.z.mul(0.18))).mul(0.5).add(0.5);
  const grain = mx_noise_float(p.mul(0.55)).mul(0.5).add(0.5);
  const upDot = clamp(dot(normalWorld, vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
  const mossMask = smoothstep(0.45, 0.82, upDot.add(grain.mul(0.28)));

  const darkRock = color(biome.isletRockColor).mul(0.58);
  const lightRock = color(biome.cliffColor);
  const mossCol = color(biome.groundAccentColor);

  const rockMix = mix(darkRock, lightRock, smoothstep(0.25, 0.78, strata.mul(0.7).add(grain.mul(0.3))));
  mat.colorNode = mix(rockMix, mossCol, mossMask.mul(biome.id === 'SEC_01' ? 0.88 : 0.48));

  if (biome.id === 'SEC_02' || biome.id === 'SEC_03') {
    const vein = smoothstep(0.14, 0.02, mx_noise_float(p.mul(0.42)).abs());
    mat.emissiveNode = color(biome.isletCoreColor).mul(vein).mul(0.85);
  }
  return mat;
}

/** Creates an organic sculpted multi-tier floating rock island spire with craggy vertical strata. */
function createSculptedIsletBodyGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(7.2, 0.65, 14.5, 22, 12, false);
  geo.translate(0, -6.2, 0);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const yNorm = clamp01((v.y + 13.45) / 14.5); // 0 = bottom tip, 1 = top rim
    const ang = Math.atan2(v.z, v.x);
    const rad = Math.hypot(v.x, v.z);

    if (rad > 0.05) {
      // Multi-lobe craggy cliff profile + stepped rock ledges
      const lobe =
        Math.sin(ang * 3 + 0.4) * 0.2 +
        Math.cos(ang * 5 - 1.1) * 0.13 +
        Math.sin(ang * 9 + v.y * 0.65) * 0.07;
      const ledge = Math.sin(yNorm * Math.PI * 5.0) * 0.11 * (1 - Math.abs(yNorm - 0.55));
      // Taper sharply toward lower crag while overhanging slightly near top rim
      const silhouette = yNorm > 0.82 ? 1.0 + (yNorm - 0.82) * 0.85 : 0.35 + Math.pow(yNorm, 0.72) * 0.65;
      const scaleR = Math.max(0.18, silhouette * (1 + lobe + ledge));
      v.x = (v.x / rad) * 7.2 * scaleR;
      v.z = (v.z / rad) * 7.2 * scaleR;
    }

    // Undulating mossy top terrace + jagged underside rock stalactites
    if (yNorm > 0.94) {
      v.y += Math.sin(v.x * 0.55) * Math.cos(v.z * 0.55) * 0.65 + (1 - Math.min(1, rad / 7.5)) * 0.85;
    } else if (yNorm < 0.12) {
      v.y -= Math.abs(Math.sin(ang * 4.0)) * 2.2;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Creates an undulating lush grassy cap terrace hugging the sculpted top of the floating island. */
function createIsletMeadowCapGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(7.0, 6.5, 1.35, 22, 3);
  geo.translate(0, 0.65, 0);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ang = Math.atan2(v.z, v.x);
    const rad = Math.hypot(v.x, v.z);
    if (rad > 0.05) {
      const lobe = Math.sin(ang * 3 + 0.4) * 0.2 + Math.cos(ang * 5 - 1.1) * 0.13;
      const s = 1 + lobe;
      v.x *= s;
      v.z *= s;
    }
    if (v.y > 0.7) {
      v.y += Math.sin(v.x * 0.5) * Math.cos(v.z * 0.5) * 0.55 + Math.max(0, 1 - rad / 7.4) * 0.75;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

/**
 * Builds PS4-Grade Multi-Tier Fantasy Floating Islands (Zelda TotK / Granblue / Celestia aesthetic):
 * - Sculpted multi-strata mossy cliff spires + orbiting satellite rock chunks
 * - Lush undulating grass caps with sculpted mini trees & ancient temple archways / ruins
 * - Embedded glowing Aether Crystal clusters protruding organically from cliff undersides
 * - Cascading translucent Aether/Lava/Cyber waterfalls + soft cloud mist belt
 */
export function buildEnhancedFloatingIslets(
  biome: BiomeConfig,
  rand: () => number,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): FloatingIsletRecord[] {
  const count = ARENA_CONSTANTS.ISLET_COUNT;
  const cliffGeo = createSculptedIsletBodyGeometry();
  const capGeo = createIsletMeadowCapGeometry();
  const subRockGeo = new THREE.DodecahedronGeometry(1.4, 1);
  const crystalGeo = new THREE.OctahedronGeometry(0.95, 0);
  crystalGeo.scale(0.55, 2.35, 0.55);

  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.46, 3.6, 7);
  trunkGeo.translate(0, 1.8, 0);
  const canopyGeo = new THREE.IcosahedronGeometry(2.1, 1);
  canopyGeo.scale(1.25, 0.78, 1.25);

  const pillarGeo = new THREE.BoxGeometry(0.95, 4.4, 0.95);
  const lintelGeo = new THREE.BoxGeometry(4.8, 0.72, 1.15);
  const waterfallGeo = new THREE.PlaneGeometry(2.4, 24, 2, 8);
  const mistPuffGeo = new THREE.PlaneGeometry(11.5, 5.2);

  const cliffMat = createStratifiedCliffMaterial(biome);
  const capMat = createToonCanopyMaterial(biome.groundAccentColor, biome.treeRimColor, 0.18);
  const barkMat = createToonCanopyMaterial(biome.treeTrunkColor, biome.cliffColor, 0.12);
  const leafMat = createToonCanopyMaterial(biome.treeCanopyPrimary, biome.treeRimColor, 0.22);
  const ruinMat = createToonCanopyMaterial(biome.cliffColor, biome.isletCoreColor, 0.14);
  const crystalMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color(biome.isletCoreColor).multiplyScalar(1.85),
    transparent: true,
    opacity: 0.94,
  });
  const wfColor = biome.id === 'SEC_02' ? '#fb923c' : biome.id === 'SEC_03' ? '#c084fc' : '#38bdf8';
  const waterfallMat = createWaterfallMaterial(wfColor);
  const mistMat = createIsletMistMaterial(biome);

  disposables.push(
    cliffGeo, capGeo, subRockGeo, crystalGeo, trunkGeo, canopyGeo, pillarGeo, lintelGeo, waterfallGeo, mistPuffGeo,
    cliffMat, capMat, barkMat, leafMat, ruinMat, crystalMat, waterfallMat, mistMat,
  );

  const islets: FloatingIsletRecord[] = [];
  for (let i = 0; i < count; i++) {
    const group = new THREE.Group();
    const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    const dist = 212 + rand() * 92;
    const baseY = 22 + (i / Math.max(1, count - 1)) * 44 + (rand() - 0.5) * 8;
    const scale = 1.05 + rand() * 0.92;

    const cliff = new THREE.Mesh(cliffGeo, cliffMat);
    const cap = new THREE.Mesh(capGeo, capMat);
    group.add(cliff, cap);

    // 1. Embedded glowing Aether Crystal clusters jutting prominently out of the cliff underside
    const crystalCount = 4 + (i % 2);
    for (let c = 0; c < crystalCount; c++) {
      const ca = (c / crystalCount) * Math.PI * 2 + i * 0.7;
      const shard = new THREE.Mesh(crystalGeo, crystalMat);
      shard.position.set(Math.cos(ca) * (2.8 + (c % 2) * 1.4), -7.6 - (c % 3) * 1.8, Math.sin(ca) * (2.8 + (c % 2) * 1.4));
      shard.rotation.set((rand() - 0.5) * 0.65, ca, Math.PI + (rand() - 0.5) * 0.6);
      shard.scale.setScalar(1.1 + rand() * 0.75);
      group.add(shard);
    }

    // 2. Lush Multi-Tuft Mini SkyOak Trees crowning the grass terrace (2 to 3 per island)
    const treeCount = 2 + (i % 2);
    for (let t = 0; t < treeCount; t++) {
      const ta = (t / treeCount) * Math.PI * 2 + 0.5;
      const tr = t === 0 ? 1.8 : 3.2 + rand() * 1.4;
      const treeGrp = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, barkMat);
      const c1 = new THREE.Mesh(canopyGeo, leafMat); c1.position.set(0, 4.1, 0);
      const c2 = new THREE.Mesh(canopyGeo, leafMat); c2.position.set(1.25, 3.45, 0.7); c2.scale.setScalar(0.72);
      const c3 = new THREE.Mesh(canopyGeo, leafMat); c3.position.set(-1.15, 3.6, -0.55); c3.scale.setScalar(0.66);
      treeGrp.add(trunk, c1, c2, c3);
      treeGrp.position.set(Math.cos(ta) * tr, 1.25, Math.sin(ta) * tr);
      treeGrp.rotation.y = rand() * Math.PI * 2;
      treeGrp.scale.setScalar(0.75 + rand() * 0.4);
      group.add(treeGrp);
    }

    // 3. Varied Ancient Sanctuary Landmarks: Ancient Stone Archway OR Broken Columns OR Crystal Obelisk
    const variant = i % 3;
    if (variant === 0) {
      const arch = new THREE.Group();
      const pL = new THREE.Mesh(pillarGeo, ruinMat); pL.position.set(-1.7, 3.2, 0);
      const pR = new THREE.Mesh(pillarGeo, ruinMat); pR.position.set(1.7, 3.2, 0);
      const topBar = new THREE.Mesh(lintelGeo, ruinMat); topBar.position.set(0, 5.4, 0);
      arch.add(pL, pR, topBar);
      arch.position.set(-1.2, 0.2, -1.0);
      arch.rotation.y = rand() * Math.PI;
      group.add(arch);
    } else if (variant === 1) {
      const col1 = new THREE.Mesh(pillarGeo, ruinMat); col1.position.set(2.1, 3.0, -1.6); col1.rotation.z = 0.08;
      const col2 = new THREE.Mesh(pillarGeo, ruinMat); col2.position.set(-1.9, 2.4, 1.8); col2.scale.y = 0.65;
      group.add(col1, col2);
    } else {
      const obelisk = new THREE.Mesh(crystalGeo, crystalMat);
      obelisk.position.set(0.4, 4.2, -0.4);
      obelisk.scale.set(1.6, 1.85, 1.6);
      group.add(obelisk);
    }

    // 4. Orbiting satellite floating rock chunks hovering beside the island
    for (let r = 0; r < 4; r++) {
      const ra = (r / 4) * Math.PI * 2 + i;
      const rock = new THREE.Mesh(subRockGeo, cliffMat);
      rock.position.set(Math.cos(ra) * (8.4 + rand() * 3.2), -2.5 - rand() * 6.5, Math.sin(ra) * (8.4 + rand() * 3.2));
      rock.scale.set(0.55 + rand() * 0.65, 0.45 + rand() * 0.6, 0.55 + rand() * 0.65);
      rock.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      group.add(rock);
    }

    // 5. Cascading mist waterfall off the edge + soft FBM feathered cloud puffs tucked below the cliff tip
    if (i % 2 === 0) {
      const wf = new THREE.Mesh(waterfallGeo, waterfallMat);
      wf.position.set(6.2, -10.8, 0);
      wf.rotation.y = Math.PI / 2;
      wf.renderOrder = 2;
      group.add(wf);
    }
    for (let m = 0; m < 2; m++) {
      const puff = new THREE.Mesh(mistPuffGeo, mistMat);
      puff.position.set((m === 0 ? -2.2 : 2.6), -11.5 - m * 1.4, (m === 0 ? 1.5 : -1.5));
      puff.rotation.y = (m * Math.PI) / 2 + 0.4;
      puff.renderOrder = 1;
      group.add(puff);
    }

    group.position.set(Math.cos(angle) * dist, baseY, Math.sin(angle) * dist);
    group.scale.setScalar(scale);
    group.rotation.y = rand() * Math.PI * 2;
    root.add(group);

    islets.push({
      group,
      baseY,
      phase: i * 1.15 + rand() * 2.0,
      bobAmp: 1.1 + rand() * 0.65,
      rotSpeed: (rand() - 0.5) * 0.045,
    });
  }
  return islets;
}
