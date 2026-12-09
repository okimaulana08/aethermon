import * as THREE from 'three/webgpu';

export const OAK_BASE_HEIGHT = 9.0;
export const PINE_BASE_HEIGHT = 13.4;

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function mergeSimpleGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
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
    for (let i = 0; i < p.count; i++) {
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
      for (let i = 0; i < p.count; i++) idx[iOff++] = vOff + i;
    }
    vOff += p.count;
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
 * Small-Magic Broadleaf Oak (matching Gambar 1):
 * - Clean gently flared warm-brown trunk splitting into sturdy spreading canopy boughs
 * - 7 overlapping billowing crown lobes built from 154 painterly alpha-cutout leaf cards
 * - Unified transferred spherical+lobe crown normals + interior-to-rim AO (`aLeafMeta`)
 */
export function createSmallMagicOakGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  foliageGeo: THREE.BufferGeometry;
} {
  const trunkParts: THREE.BufferGeometry[] = [];
  const mainTrunk = new THREE.CylinderGeometry(0.36, 0.72, 4.9, 10, 5);
  mainTrunk.translate(0, 2.25, 0);
  const tPos = mainTrunk.getAttribute('position');
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const y = tPos.getY(i);
    const z = tPos.getZ(i);
    const ang = Math.atan2(z, x);
    const baseFlare = y < 1.2 ? 1.0 + Math.pow(1.0 - Math.max(0, y) / 1.2, 2.0) * 0.24 : 1.0;
    const ripple = 1.0 + Math.sin(ang * 4 + y * 0.7) * 0.05;
    const leanX = Math.max(0, y) * 0.032;
    tPos.setXYZ(i, x * baseFlare * ripple + leanX, y, z * baseFlare * ripple);
  }
  mainTrunk.computeVertexNormals();
  trunkParts.push(mainTrunk);

  const boughs: Array<[number, number, number, number, number]> = [
    [0.25, 4.05, 0.62, 0.12, 2.9],
    [1.85, 4.2, 0.56, -0.18, 2.65],
    [3.35, 3.95, 0.68, 0.14, 2.95],
    [4.9, 4.15, 0.58, -0.15, 2.55],
    [0.9, 4.5, 0.24, 0.1, 2.4],
  ];
  for (const [yaw, yStart, tilt, roll, len] of boughs) {
    const br = new THREE.CylinderGeometry(0.11, 0.27, len, 7);
    br.translate(0, len * 0.5, 0);
    br.rotateZ(tilt);
    br.rotateX(roll);
    br.rotateY(yaw);
    br.translate(0.12, yStart, 0);
    trunkParts.push(br);
  }

  const lobes: Array<[number, number, number, number]> = [
    [0.05, 7.05, 0.0, 2.95],
    [-2.75, 6.4, 0.35, 2.65],
    [2.75, 6.75, -0.25, 2.52],
    [3.75, 5.6, 0.85, 1.92],
    [0.35, 6.0, 2.25, 2.3],
    [-0.45, 6.2, -2.2, 2.32],
    [0.45, 8.45, -0.15, 2.02],
  ];

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const leafMeta: number[] = [];
  const indices: number[] = [];

  const rand = createRng(50217);
  const quad = new THREE.PlaneGeometry(1, 1);
  const qPos = quad.getAttribute('position');
  const qUv = quad.getAttribute('uv');
  const m = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const gNorm = new THREE.Vector3();
  const lNorm = new THREE.Vector3();
  const centroid = new THREE.Vector3(0.15, 6.35, 0.0);

  for (const [lx, ly, lz, rad] of lobes) {
    const cardsInLobe = 24;
    for (let c = 0; c < cardsInLobe; c++) {
      const isCore = c < 7;
      const phi = Math.acos(1 - 2 * ((c + 0.5) / cardsInLobe));
      const theta = Math.PI * (1 + Math.sqrt(5)) * c + rand() * 0.6;
      const dirX = Math.sin(phi) * Math.cos(theta);
      const dirY = Math.cos(phi) * 0.82;
      const dirZ = Math.sin(phi) * Math.sin(theta);

      const dist = isCore ? (0.14 + rand() * 0.38) * rad : (0.62 + rand() * 0.38) * rad;
      const cx = lx + dirX * dist;
      const cy = ly + dirY * dist;
      const cz = lz + dirZ * dist;
      const cardSize = isCore ? 2.4 + rand() * 0.72 : 2.35 + rand() * 1.0;

      euler.set(
        (rand() - 0.5) * 1.15,
        Math.atan2(dirX, dirZ) + (rand() - 0.5) * 0.9,
        (rand() - 0.5) * Math.PI,
      );
      quat.setFromEuler(euler);
      m.compose(new THREE.Vector3(cx, cy, cz), quat, new THREE.Vector3(cardSize, cardSize, 1));

      const clusterRand = rand();
      const flipU = rand() > 0.5 ? 1 : 0;
      const vBase = positions.length / 3;
      for (let vi = 0; vi < qPos.count; vi++) {
        v.fromBufferAttribute(qPos, vi).applyMatrix4(m);
        positions.push(v.x, v.y, v.z);

        gNorm.set(v.x - centroid.x, (v.y - centroid.y) * 1.18, v.z - centroid.z).normalize();
        lNorm.set(v.x - lx, v.y - ly, v.z - lz).normalize();
        gNorm.multiplyScalar(0.72).addScaledVector(lNorm, 0.28).normalize();
        normals.push(gNorm.x, gNorm.y, gNorm.z);

        const u = flipU ? 1 - qUv.getX(vi) : qUv.getX(vi);
        uvs.push(u, qUv.getY(vi));

        const heightAo = Math.max(0, Math.min(1, (v.y - 4.3) / 4.6));
        const radialAo = Math.max(0, Math.min(1, v.distanceTo(centroid) / 4.4));
        const ao = Math.max(0.12, Math.min(1.0, (isCore ? 0.16 : 0.34) + heightAo * 0.44 + radialAo * 0.34));
        leafMeta.push(ao, clusterRand);
      }
      indices.push(vBase, vBase + 1, vBase + 2, vBase + 2, vBase + 1, vBase + 3);
    }
  }
  quad.dispose();

  const foliageGeo = new THREE.BufferGeometry();
  foliageGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  foliageGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  foliageGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  foliageGeo.setAttribute('aLeafMeta', new THREE.Float32BufferAttribute(leafMeta, 2));
  foliageGeo.setIndex(indices);
  foliageGeo.computeBoundingSphere();

  return { trunkGeo: mergeSimpleGeos(trunkParts), foliageGeo };
}

/**
 * Small-Magic Tall Stylized Conifer Pine (matching Gambar 2):
 * - Tall stately tapered conifer trunk with exposed lower stem
 * - 14 vertical tiers of crossed drooping fern-like pine-frond boughs tapering to a feathery spire
 * - Inner-to-tip needle AO & radial normals for glowing backlit pine silhouettes against the sky!
 */
export function createSmallMagicPineGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  foliageGeo: THREE.BufferGeometry;
} {
  const trunk = new THREE.CylinderGeometry(0.06, 0.54, 12.6, 8, 7);
  trunk.translate(0, 5.95, 0);
  const tPos = trunk.getAttribute('position');
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const y = tPos.getY(i);
    const z = tPos.getZ(i);
    const baseFlare = y < 1.3 ? 1.0 + Math.pow(1.0 - Math.max(0, y) / 1.3, 2.0) * 0.22 : 1.0;
    const sway = Math.sin(y * 0.35) * 0.08;
    tPos.setXYZ(i, x * baseFlare + sway, y, z * baseFlare);
  }
  trunk.computeVertexNormals();

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const leafMeta: number[] = [];
  const indices: number[] = [];

  const rand = createRng(88419);
  const tiers = 18;

  const pushFrondCard = (
    originX: number,
    originY: number,
    originZ: number,
    yaw: number,
    pitch: number,
    roll: number,
    width: number,
    length: number,
    heightNorm: number,
    clusterRand: number,
  ) => {
    const halfW = width * 0.5;
    const localPts: Array<[number, number, number, number, number]> = [
      [-halfW, 0, 0.0, 0, 0],
      [halfW, 0, 0.0, 1, 0],
      [-halfW * 0.94, -length * 0.16, length, 0, 1],
      [halfW * 0.94, -length * 0.16, length, 1, 1],
    ];
    const euler = new THREE.Euler(pitch, yaw, roll, 'YXZ');
    const quat = new THREE.Quaternion().setFromEuler(euler);
    const v = new THREE.Vector3();
    const outDir = new THREE.Vector3(Math.sin(yaw), 0.34 + heightNorm * 0.48, Math.cos(yaw)).normalize();

    const vBase = positions.length / 3;
    for (const [lx, ly, lz, u, vt] of localPts) {
      v.set(lx, ly, lz).applyQuaternion(quat);
      positions.push(originX + v.x, originY + v.y, originZ + v.z);
      normals.push(outDir.x, outDir.y, outDir.z);
      uvs.push(u, vt);
      const ao = Math.max(0.14, Math.min(1.0, 0.14 + vt * 0.6 + heightNorm * 0.3));
      leafMeta.push(ao, clusterRand);
    }
    indices.push(vBase, vBase + 1, vBase + 2, vBase + 2, vBase + 1, vBase + 3);
  };

  for (let t = 0; t < tiers; t++) {
    const h = t / (tiers - 1);
    const tierY = 2.15 + h * 10.6;
    // Full, majestic conifer silhouette matching Gambar 2 (broad bottom skirt tapering smoothly to lush feathery crown!)
    const baseLen = 1.25 + Math.pow(1.0 - h, 0.78) * 4.15;
    const branches = h < 0.3 ? 10 : h < 0.65 ? 9 : h < 0.86 ? 7 : 5;
    const tierOffset = t * 2.39996;

    for (let b = 0; b < branches; b++) {
      const yaw = tierOffset + (b / branches) * Math.PI * 2 + (rand() - 0.5) * 0.32;
      const bLen = baseLen * (0.84 + rand() * 0.32);
      const bWidth = bLen * (0.82 + rand() * 0.18);
      const droopPitch = 0.24 - h * 0.36 + (rand() - 0.5) * 0.16;
      const trunkR = 0.08 + (1 - h) * 0.24;
      const ox = Math.sin(yaw) * trunkR;
      const oz = Math.cos(yaw) * trunkR;
      const oy = tierY + (rand() - 0.5) * 0.34;
      const cRand = rand();

      pushFrondCard(ox, oy, oz, yaw, droopPitch, (rand() - 0.5) * 0.28, bWidth, bLen, h, cRand);
      pushFrondCard(ox, oy + 0.1, oz, yaw, droopPitch - 0.08, 0.68 * (b % 2 === 0 ? 1 : -1), bWidth * 0.84, bLen * 0.94, h, cRand);
    }
  }

  // Lush feathery conifer spire crown (5 crossed upright-tilted boughs crowning y = 11.4..13.8)
  for (let s = 0; s < 5; s++) {
    const yaw = (s / 5) * Math.PI * 2 + 0.25;
    pushFrondCard(0, 11.65 + (s % 2) * 0.45, 0, yaw, -Math.PI * 0.44, 0, 1.85, 2.25, 1.0, rand());
  }

  const foliageGeo = new THREE.BufferGeometry();
  foliageGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  foliageGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  foliageGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  foliageGeo.setAttribute('aLeafMeta', new THREE.Float32BufferAttribute(leafMeta, 2));
  foliageGeo.setIndex(indices);
  foliageGeo.computeBoundingSphere();

  return { trunkGeo: trunk, foliageGeo };
}
