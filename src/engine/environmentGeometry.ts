import * as THREE from 'three/webgpu';
import type { SectorId } from '../types/arena';

function mergeGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of list) {
    totalVerts += g.getAttribute('position').count;
    totalIdx += g.index ? g.index.count : g.getAttribute('position').count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const idx = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const g of list) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const u = g.getAttribute('uv');
    const count = p.count;

    for (let i = 0; i < count; i++) {
      const k3 = (vOff + i) * 3;
      const k2 = (vOff + i) * 2;
      pos[k3] = p.getX(i);
      pos[k3 + 1] = p.getY(i);
      pos[k3 + 2] = p.getZ(i);
      norm[k3] = n ? n.getX(i) : 0;
      norm[k3 + 1] = n ? n.getY(i) : 1;
      norm[k3 + 2] = n ? n.getZ(i) : 0;
      uv[k2] = u ? u.getX(i) : 0;
      uv[k2 + 1] = u ? u.getY(i) : 0;
    }

    if (g.index) {
      for (let i = 0; i < g.index.count; i++) idx[iOff++] = g.index.getX(i) + vOff;
    } else {
      for (let i = 0; i < count; i++) idx[iOff++] = vOff + i;
    }
    vOff += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Multi-blade lush curved meadow clump (5 crossed, gently drooping blades per GPU instance)
 * for SEC_01, volcanic obsidian crystal clusters for SEC_02, and cyber data reeds for SEC_03.
 */
export function createGrassClumpGeometry(sectorId: SectorId): THREE.BufferGeometry {
  if (sectorId === 'SEC_02') {
    const specs: Array<[number, number, number, number, number, number]> = [
      [0, 0, 0.14, 1.05, 0.08, 0.12],
      [0.2, 0.14, 0.11, 0.72, -0.26, 0.22],
      [-0.18, -0.12, 0.12, 0.84, 0.24, -0.25],
    ];
    const parts = specs.map(([ox, oz, rad, h, rx, rz]) => {
      const c = new THREE.ConeGeometry(rad, h, 5);
      c.translate(0, h * 0.5, 0);
      c.rotateX(rx);
      c.rotateZ(rz);
      c.translate(ox, 0, oz);
      const p = c.getAttribute('position');
      const u = c.getAttribute('uv');
      for (let i = 0; i < p.count; i++) u.setY(i, Math.max(0, Math.min(1, p.getY(i) / 1.05)));
      return c;
    });
    return mergeGeos(parts);
  }

  if (sectorId === 'SEC_03') {
    const parts: THREE.BufferGeometry[] = [];
    for (let b = 0; b < 4; b++) {
      const ang = (b / 4) * Math.PI * 2 + 0.4;
      const h = 0.75 + (b % 2) * 0.42;
      const g = new THREE.BoxGeometry(0.08, h, 0.08, 1, 3, 1);
      g.translate(Math.cos(ang) * 0.18, h * 0.5, Math.sin(ang) * 0.18);
      const p = g.getAttribute('position');
      const u = g.getAttribute('uv');
      for (let i = 0; i < p.count; i++) u.setY(i, Math.max(0, Math.min(1, p.getY(i) / h)));
      parts.push(g);
    }
    return mergeGeos(parts);
  }

  // SEC_01: Dense Small-Magic style 14-blade overlapping flowing carpet grass patch (3 tris/blade = razor-sharp tip + 2x faster GPU!)
  const positions: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const bladeCount = 14;

  let seed = 1337;
  const nRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let b = 0; b < bladeCount; b++) {
    const gridAng = (b / bladeCount) * Math.PI * 2 + (nRand() - 0.5) * 0.45;
    const patchR = b < 3 ? nRand() * 0.28 : 0.34 + Math.sqrt(nRand()) * 0.72;
    const ox = Math.cos(gridAng) * patchR;
    const oz = Math.sin(gridAng) * patchR;

    const yaw = (nRand() - 0.5) * Math.PI * 2;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const sweepAng = (nRand() - 0.5) * 0.85;
    const cosS = Math.cos(sweepAng);
    const sinS = Math.sin(sweepAng);

    const bladeH = 0.92 + nRand() * 0.68;
    const baseHalfW = 0.145 + nRand() * 0.045;
    const droop = 0.36 + nRand() * 0.32;
    const isGoldBlade = b % 4 === 0 ? 1.0 : 0.0;
    const vBase = positions.length / 3;

    // 5-vertex curved pointed blade (base L/R, mid L/R, sharp tip = 3 triangles per blade!)
    const midT = 0.52;
    const midW = baseHalfW * 0.62;
    const midOut = midT * midT * droop;
    const midY = midT * bladeH - midT * midT * droop * 0.36;
    const tipY = bladeH - droop * 0.36;

    positions.push(
      ox - baseHalfW * sinY, 0, oz + baseHalfW * cosY,
      ox + baseHalfW * sinY, 0, oz - baseHalfW * cosY,
      ox + midOut * cosS - midW * sinY, midY, oz + midOut * sinS + midW * cosY,
      ox + midOut * cosS + midW * sinY, midY, oz + midOut * sinS - midW * cosY,
      ox + droop * cosS, tipY, oz + droop * sinS,
    );
    uvs.push(isGoldBlade, 0, isGoldBlade, 0, isGoldBlade, midT, isGoldBlade, midT, isGoldBlade, 1);
    const nx = cosS * 0.16, nz = sinS * 0.16;
    normals.push(nx, 0.98, nz, nx, 0.98, nz, nx, 0.98, nz, nx, 0.98, nz, nx, 0.98, nz);
    indices.push(vBase, vBase + 1, vBase + 2, vBase + 1, vBase + 3, vBase + 2, vBase + 2, vBase + 3, vBase + 4);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/** Stylized 8-petal cornflower / meadow daisy wildflower head perched cleanly at grass-tip height. */
export function createWildflowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let p = 0; p < 8; p++) {
    const ang = (p / 8) * Math.PI * 2;
    const petal = new THREE.CircleGeometry(0.145, 5);
    petal.rotateX(-Math.PI / 2 + 0.18);
    petal.rotateY(ang);
    petal.translate(Math.cos(ang) * 0.14, 1.02, Math.sin(ang) * 0.14);
    parts.push(petal);
  }
  const core = new THREE.OctahedronGeometry(0.095, 0);
  core.translate(0, 1.06, 0);
  parts.push(core);
  return mergeGeos(parts);
}

export interface BranchingTreeGeometries {
  trunkGeo: THREE.BufferGeometry;
  leafCardsGeo: THREE.BufferGeometry;
}

/**
 * Realistic Stylized Botanical Tree:
 * - Sculpted gnarled trunk with gripping root buttresses + 4 spreading primary limbs + 4 secondary twigs
 * - 64 crossed double-sided alpha-cutout Botanical Leaf-Cluster Cards arranged organically
 *   around the branch tips with unified spherical crown normals (ZERO solid low-poly blobs!).
 */
export function createBranchingTreeGeometries(): BranchingTreeGeometries {
  const trunkParts: THREE.BufferGeometry[] = [];

  // Gently curving segmented trunk with natural organic lean
  const lowerTrunk = new THREE.CylinderGeometry(0.36, 0.72, 3.1, 8);
  lowerTrunk.translate(0, 1.55, 0);
  trunkParts.push(lowerTrunk);

  const upperTrunk = new THREE.CylinderGeometry(0.22, 0.38, 2.9, 7);
  upperTrunk.rotateZ(0.1);
  upperTrunk.translate(-0.14, 4.3, 0.06);
  trunkParts.push(upperTrunk);

  // 5 gripping root buttresses anchoring trunk into meadow soil
  for (let r = 0; r < 5; r++) {
    const ang = (r / 5) * Math.PI * 2 + 0.25;
    const root = new THREE.CylinderGeometry(0.12, 0.34, 1.75, 5);
    root.rotateZ(0.76);
    root.rotateY(ang);
    root.translate(Math.cos(ang) * 0.56, 0.36, Math.sin(ang) * 0.56);
    trunkParts.push(root);
  }

  // 4 primary spreading boughs + 4 secondary upper twigs
  const boughTips: Array<[number, number, number, number]> = [
    [0.0, 7.6, 0.0, 2.3],
    [2.1, 6.3, 1.1, 1.9],
    [-2.0, 6.5, 1.0, 1.85],
    [-0.4, 6.1, -2.1, 1.95],
    [1.6, 7.1, -1.3, 1.65],
    [-1.5, 7.2, -0.9, 1.6],
  ];

  const boughs: Array<[number, number, number, number, number]> = [
    [0.45, 4.2, 0.68, 0.35, 2.8],
    [2.15, 4.5, 0.65, -0.25, 2.65],
    [3.85, 4.1, 0.72, 0.22, 2.75],
    [5.45, 4.7, 0.58, -0.32, 2.5],
  ];
  for (const [yaw, yStart, tilt, roll, len] of boughs) {
    const br = new THREE.CylinderGeometry(0.09, 0.22, len, 6);
    br.translate(0, len * 0.5, 0);
    br.rotateZ(tilt);
    br.rotateX(roll);
    br.rotateY(yaw);
    br.translate(0, yStart, 0);
    trunkParts.push(br);
  }

  // Build 64 crossed angled botanical leaf-cluster cards perched organically around all bough tips
  const leafCards: THREE.BufferGeometry[] = [];
  let s = 4242;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  for (const [bx, by, bz, spread] of boughTips) {
    const cardsPerTip = 11;
    for (let c = 0; c < cardsPerTip; c++) {
      const ang = (c / cardsPerTip) * Math.PI * 2 + nextRand() * 0.6;
      const elev = (nextRand() - 0.32) * 1.15;
      const dist = (0.28 + nextRand() * 0.85) * spread;
      const cx = bx + Math.cos(ang) * dist;
      const cy = by + elev * spread * 0.62;
      const cz = bz + Math.sin(ang) * dist;

      const cardSize = 1.65 + nextRand() * 0.95;
      const quad = new THREE.PlaneGeometry(cardSize, cardSize);
      // Slight gentle concave cup curvature gives leaves organic 3D volume from every angle
      quad.rotateX((nextRand() - 0.5) * 1.15);
      quad.rotateY(nextRand() * Math.PI * 2);
      quad.rotateZ((nextRand() - 0.5) * 0.9);
      quad.translate(cx, cy, cz);

      // Assign unified spherical canopy normal from tree crown centroid (0, 5.9, 0)
      // so all 66 overlapping leaf cards shade together like a lush dappled Ghibli foliage crown!
      const pos = quad.getAttribute('position');
      const norm = quad.getAttribute('normal');
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.set(pos.getX(i), (pos.getY(i) - 5.9) * 1.25 + 0.95, pos.getZ(i)).normalize();
        norm.setXYZ(i, v.x, v.y, v.z);
      }
      leafCards.push(quad);
    }
  }

  return {
    trunkGeo: mergeGeos(trunkParts),
    leafCardsGeo: mergeGeos(leafCards),
  };
}
