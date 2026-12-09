import * as THREE from 'three/webgpu';
import { clamp, color, dot, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, time, vec3 } from 'three/tsl';
import type { BiomeConfig } from '../types/arena';
import { getTerrainHeight, LAKE_CONFIG } from './terrainField';

/** Sculpted craggy angular cliff/boulder geometry with faceted planes (replaces smooth grey beans!). */
export function createAngularBoulderGeometry(baseRadius = 1.9): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(baseRadius, 1);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const ang = Math.atan2(v.z, v.x);
    const facet = 0.8 + Math.abs(Math.sin(ang * 3.0 + v.y * 0.9)) * 0.32 + Math.cos(ang * 5.0 - v.x * 0.8) * 0.14;
    // Flatten underside slightly, chisel upper rock ledges angularly
    const sy = v.y < -0.2 ? 0.55 : v.y > 0.7 ? 0.78 : 0.94;
    p.setXYZ(i, v.x * facet * 1.15, v.y * sy * facet, v.z * facet * 1.05);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Pure WebGPU TSL Stratified Mossy Cliff Rock Material:
 * Layered warm granite/limestone striations + dark crevices + lush emerald moss creeping on top surfaces!
 */
export function createMossyRockMaterial(biome: BiomeConfig): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.05 });
  const p = positionWorld;
  const strata = mx_noise_float(vec3(p.x.mul(0.26), p.y.mul(0.95), p.z.mul(0.26))).mul(0.5).add(0.5);
  const grain = mx_noise_float(p.mul(0.85)).mul(0.5).add(0.5);
  const crevice = smoothstep(0.18, 0.72, strata.mul(0.65).add(grain.mul(0.35)));

  const darkRock = color(biome.cliffColor).mul(0.52);
  const lightRock = color(biome.id === 'SEC_01' ? '#9c9586' : biome.cliffColor).mul(1.12);
  const rockCol = mix(darkRock, lightRock, crevice);

  const upDot = clamp(dot(normalWorld, vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
  const mossNoise = mx_noise_float(p.mul(0.55).add(vec3(2.1, 0.0, -1.7))).mul(0.28);
  const mossMask = smoothstep(0.42, 0.76, upDot.add(mossNoise));
  const mossCol = color(biome.id === 'SEC_01' ? '#3b8c38' : biome.groundAccentColor);

  mat.colorNode = mix(rockCol, mossCol, mossMask.mul(biome.id === 'SEC_01' ? 0.9 : 0.42));
  if (biome.id === 'SEC_02' || biome.id === 'SEC_03') {
    const vein = smoothstep(0.12, 0.02, mx_noise_float(p.mul(0.48)).abs());
    mat.emissiveNode = color(biome.isletCoreColor).mul(vein).mul(0.75);
  }
  return mat;
}

/** Swaying lakeside cattail reeds & marsh rushes clustering organically around the Lake shore & Pier. */
export function buildLakesideReeds(
  biome: BiomeConfig,
  rand: () => number,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  if (biome.id !== 'SEC_01') return;
  const { centerX, centerZ, radiusX, radiusZ, rotRad, waterY } = LAKE_CONFIG;

  const stemGeo = new THREE.CylinderGeometry(0.032, 0.06, 2.35, 5, 4);
  stemGeo.translate(0, 1.17, 0);
  const headGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.48, 6);
  headGeo.translate(0, 2.08, 0);

  const stemMat = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color('#2d7d34'), roughness: 0.72 });
  const sway = mx_noise_float(vec3(positionWorld.x.mul(0.18).add(time.mul(0.9)), 0.5, positionWorld.z.mul(0.18))).mul(0.22);
  const bend = smoothstep(0.2, 2.35, positionWorld.y.sub(waterY));
  stemMat.positionNode = vec3(sway.mul(bend), 0.0, sway.mul(0.6).mul(bend));
  const headMat = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color('#5a3520'), roughness: 0.92 });
  headMat.positionNode = stemMat.positionNode;

  const reedCount = 135;
  const stems = new THREE.InstancedMesh(stemGeo, stemMat, reedCount);
  const heads = new THREE.InstancedMesh(headGeo, headMat, reedCount);
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const eul = new THREE.Euler();
  const cosR = Math.cos(-rotRad);
  const sinR = Math.sin(-rotRad);

  let idx = 0;
  const clusters = 18;
  for (let c = 0; c < clusters && idx < reedCount; c++) {
    const baseAng = (c / clusters) * Math.PI * 2 + (rand() - 0.5) * 0.22;
    const perCluster = Math.min(8, reedCount - idx);
    for (let k = 0; k < perCluster; k++) {
      const a = baseAng + (rand() - 0.5) * 0.14;
      const rr = 0.9 + rand() * 0.15;
      const lx = Math.cos(a) * radiusX * rr + (rand() - 0.5) * 1.4;
      const lz = Math.sin(a) * radiusZ * rr + (rand() - 0.5) * 1.4;
      const wx = centerX + lx * cosR - lz * sinR;
      const wz = centerZ + lx * sinR + lz * cosR;
      // Keep wooden pier walkway entrance uncluttered
      if (Math.hypot(wx - 52, wz + 37) < 4.8) continue;
      const wy = Math.min(waterY + 0.12, getTerrainHeight(wx, wz));
      pos.set(wx, wy - 0.22, wz);
      eul.set((rand() - 0.5) * 0.22, rand() * Math.PI * 2, (rand() - 0.5) * 0.22);
      quat.setFromEuler(eul);
      const hScale = 0.72 + rand() * 0.68;
      sc.set(0.9 + rand() * 0.35, hScale, 0.9 + rand() * 0.35);
      mat4.compose(pos, quat, sc);
      stems.setMatrixAt(idx, mat4);
      heads.setMatrixAt(idx, mat4);
      idx++;
    }
  }
  stems.count = idx;
  heads.count = idx;
  stems.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  root.add(stems, heads);
  disposables.push(stemGeo, headGeo, stemMat, headMat);
}

/** Builds 4 carved stone arch bridges with low parapets & glowing lanterns spanning the courtyard ring-canal. */
export function buildCourtyardArchBridges(
  biome: BiomeConfig,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const stoneMat = new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color(biome.id === 'SEC_01' ? '#d8ccb0' : biome.id === 'SEC_02' ? '#3a2d28' : '#26224f'),
    roughness: 0.86,
    metalness: 0.06,
  });
  const trimMat = new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color(biome.id === 'SEC_01' ? '#9e9278' : biome.cliffColor),
    roughness: 0.88,
  });
  const lampMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color(biome.id === 'SEC_03' ? '#38bdf8' : '#fde047').multiplyScalar(1.95),
  });

  // Gently arched stone slab deck spanning R 13.4 .. 18.2 (5.2m long x 4.6m wide)
  const deckGeo = new THREE.BoxGeometry(4.6, 0.42, 5.4, 2, 1, 10);
  const dp = deckGeo.attributes.position;
  for (let i = 0; i < dp.count; i++) {
    const z = dp.getZ(i);
    const arch = Math.cos((z / 2.7) * Math.PI * 0.5) * 0.62;
    dp.setY(i, dp.getY(i) + arch);
  }
  deckGeo.computeVertexNormals();

  const railGeo = new THREE.BoxGeometry(0.36, 0.58, 5.2, 1, 1, 8);
  const rp = railGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const z = rp.getZ(i);
    rp.setY(i, rp.getY(i) + Math.cos((z / 2.6) * Math.PI * 0.5) * 0.62);
  }
  railGeo.computeVertexNormals();

  const postGeo = new THREE.BoxGeometry(0.56, 1.35, 0.56);
  const lampGeo = new THREE.OctahedronGeometry(0.28, 0);
  disposables.push(stoneMat, trimMat, lampMat, deckGeo, railGeo, postGeo, lampGeo);

  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    const grp = new THREE.Group();
    const deck = new THREE.Mesh(deckGeo, stoneMat);
    deck.position.y = 0.08; deck.receiveShadow = true; deck.castShadow = true;
    const railL = new THREE.Mesh(railGeo, trimMat);
    railL.position.set(-2.12, 0.42, 0); railL.castShadow = true;
    const railR = new THREE.Mesh(railGeo, trimMat);
    railR.position.set(2.12, 0.42, 0); railR.castShadow = true;
    grp.add(deck, railL, railR);

    for (const sx of [-2.12, 2.12]) {
      for (const sz of [-2.45, 2.45]) {
        const post = new THREE.Mesh(postGeo, trimMat);
        post.position.set(sx, 0.68, sz); post.castShadow = true;
        const lamp = new THREE.Mesh(lampGeo, lampMat);
        lamp.position.set(sx, 1.56, sz);
        grp.add(post, lamp);
      }
    }
    grp.position.set(Math.sin(ang) * 15.7, 0, Math.cos(ang) * 15.7);
    grp.rotation.y = ang;
    root.add(grp);
  }
}
