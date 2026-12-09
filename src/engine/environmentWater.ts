import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  float,
  fract,
  length,
  max,
  mix,
  mx_noise_float,
  normalWorld,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  time,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { BiomeConfig } from '../types/arena';
import { ARENA_CONSTANTS } from './biomes';
import { buildLakesideReeds, createAngularBoulderGeometry, createMossyRockMaterial } from './environmentDetails';
import { createIslandGroundMaterial, createToonCanopyMaterial, createWaterfallMaterial } from './shaders/environmentShaders';
import { getTerrainHeight, LAKE_CONFIG } from './terrainField';

/**
 * Builds the expanded 180m sculpted sky-island top terrain (flat courtyard r<=54m, rolling hills,
 * carved lake valley basin) + tapered rocky cliff underside.
 */
export function buildSculptedIslandTerrain(
  biome: BiomeConfig,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const { ISLAND_RADIUS, ISLAND_THICKNESS } = ARENA_CONSTANTS;
  const rings = 64;
  const segs = 76;

  // High-resolution polar grid disc displaced cleanly by deterministic getTerrainHeight(x, z)
  const positions: number[] = [0, 0, 0];
  const uvs: number[] = [0.5, 0.5];
  const indices: number[] = [];

  for (let rIdx = 1; rIdx <= rings; rIdx++) {
    const t = rIdx / rings;
    // Concentrate slightly extra ring detail across the 54..175m hill & lake zone
    const radius = ISLAND_RADIUS * (t < 0.25 ? t * 1.2 : 0.3 + ((t - 0.25) / 0.75) * 0.7);
    for (let sIdx = 0; sIdx < segs; sIdx++) {
      const ang = (sIdx / segs) * Math.PI * 2;
      const x = Math.cos(ang) * radius;
      const z = Math.sin(ang) * radius;
      const y = getTerrainHeight(x, z);
      positions.push(x, y, z);
      uvs.push(0.5 + (x / (ISLAND_RADIUS * 2)), 0.5 + (z / (ISLAND_RADIUS * 2)));
    }
  }

  // Inner fan connecting center vertex 0 to ring 1
  for (let s = 0; s < segs; s++) {
    const next = (s + 1) % segs;
    indices.push(0, 1 + next, 1 + s);
  }
  // Quads between consecutive rings
  for (let r = 0; r < rings - 1; r++) {
    const rowA = 1 + r * segs;
    const rowB = 1 + (r + 1) * segs;
    for (let s = 0; s < segs; s++) {
      const next = (s + 1) % segs;
      indices.push(rowA + s, rowA + next, rowB + s);
      indices.push(rowA + next, rowB + next, rowB + s);
    }
  }

  const topGeo = new THREE.BufferGeometry();
  topGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  topGeo.setIndex(indices);
  topGeo.computeVertexNormals();

  const topMat = createIslandGroundMaterial(biome);
  const topMesh = new THREE.Mesh(topGeo, topMat);
  topMesh.receiveShadow = true;
  root.add(topMesh);
  disposables.push(topGeo, topMat);

  // Sculpted outer rim skirt bridging the undulating rim down to the tapered cliff underside
  const rimSkirtGeo = new THREE.CylinderGeometry(ISLAND_RADIUS, ISLAND_RADIUS * 0.94, ISLAND_THICKNESS + 10, segs, 1, true);
  const rimPos = rimSkirtGeo.attributes.position;
  for (let i = 0; i < rimPos.count; i++) {
    const vx = rimPos.getX(i);
    const vy = rimPos.getY(i);
    const vz = rimPos.getZ(i);
    if (vy > 0) {
      rimPos.setY(i, getTerrainHeight(vx, vz) + 0.15);
    } else {
      rimPos.setY(i, -ISLAND_THICKNESS - 4);
    }
  }
  rimSkirtGeo.computeVertexNormals();

  const cliffMat = new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color(biome.cliffColor),
    roughness: 0.92,
    metalness: 0.05,
  });
  const rimMesh = new THREE.Mesh(rimSkirtGeo, cliffMat);
  root.add(rimMesh);

  const underGeo = new THREE.CylinderGeometry(ISLAND_RADIUS * 0.94, ISLAND_RADIUS * 0.42, 34, 20);
  const underMesh = new THREE.Mesh(underGeo, cliffMat);
  underMesh.position.y = -ISLAND_THICKNESS - 20;
  root.add(underMesh);
  disposables.push(rimSkirtGeo, underGeo, cliffMat);
}

/** Pure WebGPU TSL Stylized Lake Shader (turquoise shallows, sapphire depth, ripples, sun glint & shore foam). */
function createStylizedLakeMaterial(biome: BiomeConfig): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: biome.id === 'SEC_02' ? 0.42 : 0.1,
    metalness: biome.id === 'SEC_03' ? 0.35 : 0.18,
    transparent: true,
    opacity: biome.id === 'SEC_02' ? 0.96 : 0.88,
  });

  const xz = positionWorld.xz;
  const wave1 = sin(xz.x.mul(0.28).add(time.mul(1.65))).mul(cos(xz.y.mul(0.24).sub(time.mul(1.25))));
  const wave2 = sin(xz.x.mul(0.55).sub(xz.y.mul(0.45)).add(time.mul(2.3)));
  mat.positionNode = positionLocal.add(vec3(0.0, wave1.mul(0.08).add(wave2.mul(0.035)), 0.0));

  const n1 = mx_noise_float(vec3(xz.mul(0.24).add(vec2(time.mul(0.22), time.mul(0.14))), 1.1));
  const n2 = mx_noise_float(vec3(xz.mul(0.52).sub(vec2(time.mul(0.18), time.mul(0.28))), 3.7));
  const caustic = smoothstep(0.18, 0.78, n1.mul(0.55).add(n2.mul(0.45)).add(0.42));
  // Dancing crystalline underwater light caustic web (sharp intersecting light filaments!)
  const cWebA = mx_noise_float(vec3(xz.mul(0.48).add(vec2(time.mul(0.32), time.mul(-0.24))), 5.1)).abs();
  const cWebB = mx_noise_float(vec3(xz.mul(0.68).sub(vec2(time.mul(0.26), time.mul(0.35))), 8.4)).abs();
  const causticWeb = smoothstep(0.18, 0.015, cWebA.add(cWebB).mul(0.5));

  const pUv = uv().sub(0.5).mul(2.0);
  const radial = length(pUv);
  const shoreMask = smoothstep(0.55, 0.96, radial);
  const foamWave = sin(radial.mul(32.0).sub(time.mul(3.4)).add(n1.mul(3.0))).mul(0.5).add(0.5);
  const shoreFoam = smoothstep(0.84, 0.97, radial).mul(smoothstep(0.5, 0.88, foamWave));

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const fresnel = pow(clamp(float(1.0).sub(max(dot(normalWorld, viewDir), 0.0)), 0.0, 1.0), 4.0);
  const sunVec = new THREE.Vector3(...biome.sunPosition).normalize();
  const halfVec = normalize(viewDir.add(vec3(sunVec.x, sunVec.y, sunVec.z)));
  const ripplePerturb = normalize(normalWorld.add(vec3(n1.mul(0.18), 0.0, n2.mul(0.18))));
  const sunSpec = pow(max(dot(ripplePerturb, halfVec), 0.0), 110.0).mul(1.65);

  if (biome.id === 'SEC_02') {
    const magma = mix(color('#7c1d0c'), color('#f97316'), caustic);
    const glowCrust = smoothstep(0.52, 0.88, caustic.add(shoreMask.mul(0.25)));
    mat.colorNode = mix(magma, color('#fef08a'), glowCrust.mul(0.65));
    mat.emissiveNode = color('#fb923c').mul(glowCrust).mul(1.25);
  } else if (biome.id === 'SEC_03') {
    const grid = fract(xz.mul(0.22));
    const gLine = max(smoothstep(0.45, 0.495, grid.x.sub(0.5).abs()), smoothstep(0.45, 0.495, grid.y.sub(0.5).abs()));
    const mirror = mix(color('#15133c'), color('#38bdf8'), fresnel.mul(0.65).add(shoreMask.mul(0.35)));
    mat.colorNode = mirror.add(color('#c084fc').mul(caustic).mul(0.25));
    mat.emissiveNode = color('#22d3ee').mul(max(gLine.mul(0.7), shoreFoam.mul(0.8))).add(color('#e0f2fe').mul(sunSpec.mul(0.4)));
  } else {
    // Crystal glass-clear alpine sapphire -> vivid turquoise shallows + dancing underwater caustic light web!
    const deepWater = color('#033e6b');
    const midWater = color('#0879a6');
    const shallowTurquoise = color('#19c6d6');
    const skyTint = color('#8ce0ff');
    const waterBody = mix(
      mix(deepWater, midWater, caustic.mul(0.45).add(0.22)),
      shallowTurquoise,
      clamp(shoreMask.mul(0.88), 0.0, 1.0),
    );
    const withCaustics = waterBody.add(color('#7ff7ff').mul(causticWeb).mul(shoreMask.mul(0.45).add(0.22)));
    const withRefl = mix(withCaustics, skyTint, clamp(fresnel.mul(0.42).add(0.03), 0.0, 0.52));
    const withFoam = mix(withRefl, color('#f0fbff'), clamp(shoreFoam.mul(0.75), 0.0, 0.82));
    mat.colorNode = withFoam;
    mat.emissiveNode = color('#a5f3fc').mul(sunSpec.mul(0.82).add(causticWeb.mul(0.22))).add(color('#ffffff').mul(shoreFoam.mul(0.16)));
  }
  return mat;
}

/**
 * Populates the expanded landscape with the animated turquoise Lake, hillside Waterfall + splash mist,
 * handcrafted wooden Sanctuary Pier, shoreline boulders, lily pads, and ancient hilltop stone ruins.
 */
export function buildLakeAndLandmarks(
  biome: BiomeConfig,
  rand: () => number,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const { centerX, centerZ, radiusX, radiusZ, rotRad, waterY, waterfallTopX, waterfallTopZ, waterfallSplashX, waterfallSplashZ } = LAKE_CONFIG;

  // 1. Animated Lake Water Surface (tucks smoothly into carved lake basin banks)
  const lakeGeo = new THREE.CircleGeometry(1.0, 56);
  lakeGeo.rotateX(-Math.PI / 2);
  lakeGeo.scale(radiusX * 1.08, 1, radiusZ * 1.08);
  const lakeMat = createStylizedLakeMaterial(biome);
  const lakeMesh = new THREE.Mesh(lakeGeo, lakeMat);
  lakeMesh.position.set(centerX, waterY, centerZ);
  lakeMesh.rotation.y = -rotRad;
  lakeMesh.receiveShadow = true;
  lakeMesh.renderOrder = 1;
  root.add(lakeMesh);
  disposables.push(lakeGeo, lakeMat);

  // 2. Hillside Waterfall cascading straight from the NE Cliff Promontory into the Lake!
  const wfHex = biome.id === 'SEC_02' ? '#fb923c' : biome.id === 'SEC_03' ? '#c084fc' : '#38bdf8';
  const wfMat = createWaterfallMaterial(wfHex);
  const dx = waterfallSplashX - waterfallTopX;
  const dz = waterfallSplashZ - waterfallTopZ;
  const topY = Math.max(12, getTerrainHeight(waterfallTopX, waterfallTopZ) - 1.2);
  const fallH = topY - waterY + 1.2;
  const fallRun = Math.hypot(dx, dz);

  const fallGeo = new THREE.PlaneGeometry(9.5, fallH, 8, 18);
  const fPos = fallGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const v = (fPos.getY(i) / fallH) + 0.5; // 0 bottom -> 1 top
    const archOut = Math.sin(v * Math.PI) * 2.1 + (1 - v) * (fallRun * 0.48);
    fPos.setZ(i, archOut);
  }
  fallGeo.computeVertexNormals();
  const wfMesh = new THREE.Mesh(fallGeo, wfMat);
  wfMesh.position.set((waterfallTopX + waterfallSplashX) * 0.5, waterY + fallH * 0.5 - 0.6, (waterfallTopZ + waterfallSplashZ) * 0.5);
  wfMesh.lookAt(centerX, wfMesh.position.y, centerZ);
  wfMesh.renderOrder = 2;
  root.add(wfMesh);

  // Waterfall foaming splash ring + spray halo on the lake surface
  const splashGeo = new THREE.RingGeometry(1.4, 7.6, 28);
  splashGeo.rotateX(-Math.PI / 2);
  const splashMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color(biome.id === 'SEC_02' ? '#fed7aa' : '#f0f9ff'),
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const splashRing = new THREE.Mesh(splashGeo, splashMat);
  splashRing.position.set(waterfallSplashX, waterY + 0.14, waterfallSplashZ);
  splashRing.renderOrder = 2;
  root.add(splashRing);
  disposables.push(fallGeo, wfMat, splashGeo, splashMat);

  // 3. Handcrafted Wooden Sanctuary Pier extending from the West shore into the lake
  buildSanctuaryPier(biome, root, disposables);

  // 4. Angular Mossy Shoreline Cliff Boulders, Cattail Reeds & Floating Lily Pads
  const rockGeo = createAngularBoulderGeometry(1.8);
  const rockMat = createMossyRockMaterial(biome);
  const shoreCount = 26;
  const shoreRocks = new THREE.InstancedMesh(rockGeo, rockMat, shoreCount);
  shoreRocks.castShadow = true;
  shoreRocks.receiveShadow = true;
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const eul = new THREE.Euler();
  const cosR = Math.cos(-rotRad);
  const sinR = Math.sin(-rotRad);

  for (let i = 0; i < shoreCount; i++) {
    const a = (i / shoreCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
    // Leave clean opening around the West wooden pier (angle ~ PI)
    const lx = Math.cos(a) * radiusX * (0.94 + rand() * 0.16);
    const lz = Math.sin(a) * radiusZ * (0.94 + rand() * 0.16);
    const wx = centerX + lx * cosR - lz * sinR;
    const wz = centerZ + lx * sinR + lz * cosR;
    const wy = getTerrainHeight(wx, wz);
    pos.set(wx, Math.max(waterY - 0.4, wy + 0.2), wz);
    eul.set((rand() - 0.5) * 0.3, rand() * Math.PI * 2, (rand() - 0.5) * 0.3);
    quat.setFromEuler(eul);
    const s = 0.75 + rand() * 1.45;
    sc.set(s * (0.9 + rand() * 0.4), s * 0.75, s);
    mat4.compose(pos, quat, sc);
    shoreRocks.setMatrixAt(i, mat4);
  }
  shoreRocks.instanceMatrix.needsUpdate = true;
  root.add(shoreRocks);
  disposables.push(rockGeo, rockMat);
  buildLakesideReeds(biome, rand, root, disposables);

  if (biome.id === 'SEC_01') {
    const padGeo = new THREE.CylinderGeometry(0.9, 0.9, 0.06, 12, 1, false, 0.25, Math.PI * 1.88);
    const padMat = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color('#2f8f4e'), roughness: 0.58 });
    const pads = new THREE.InstancedMesh(padGeo, padMat, 22);
    for (let i = 0; i < 22; i++) {
      const a = Math.PI * 0.65 + rand() * Math.PI * 0.78;
      const rr = 0.52 + rand() * 0.35;
      const lx = Math.cos(a) * radiusX * rr;
      const lz = Math.sin(a) * radiusZ * rr;
      pos.set(centerX + lx * cosR - lz * sinR, waterY + 0.06, centerZ + lx * sinR + lz * cosR);
      eul.set(0, rand() * Math.PI * 2, 0);
      quat.setFromEuler(eul);
      sc.setScalar(0.65 + rand() * 0.85);
      mat4.compose(pos, quat, sc);
      pads.setMatrixAt(i, mat4);
    }
    pads.instanceMatrix.needsUpdate = true;
    root.add(pads);
    disposables.push(padGeo, padMat);
  }

  // 5. Ancient Stone Sanctuary Ruins crowning the North-West & North Hilltop Vistas
  buildHilltopRuins(biome, root, disposables);
}

function buildSanctuaryPier(
  biome: BiomeConfig,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const pierGroup = new THREE.Group();
  const woodMat = new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color(biome.id === 'SEC_03' ? '#312e81' : '#785032'),
    roughness: 0.86,
  });
  const lanternMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color(biome.id === 'SEC_03' ? '#22d3ee' : '#fde047').multiplyScalar(1.9),
  });
  const deckGeo = new THREE.BoxGeometry(15.5, 0.42, 4.4);
  const pilingGeo = new THREE.CylinderGeometry(0.28, 0.32, 5.2, 8);
  const postGeo = new THREE.CylinderGeometry(0.18, 0.2, 2.3, 8);
  const lampGeo = new THREE.OctahedronGeometry(0.42, 0);
  disposables.push(woodMat, lanternMat, deckGeo, pilingGeo, postGeo, lampGeo);

  const deck = new THREE.Mesh(deckGeo, woodMat);
  deck.position.set(7.2, 0.95, 0);
  deck.castShadow = true;
  deck.receiveShadow = true;
  pierGroup.add(deck);

  for (const px of [1.2, 5.4, 9.6, 13.8]) {
    for (const pz of [-1.85, 1.85]) {
      const pile = new THREE.Mesh(pilingGeo, woodMat);
      pile.position.set(px, -1.5, pz);
      pile.castShadow = true;
      pierGroup.add(pile);
    }
  }
  for (const pz of [-1.85, 1.85]) {
    const post = new THREE.Mesh(postGeo, woodMat);
    post.position.set(14.2, 2.1, pz);
    const lamp = new THREE.Mesh(lampGeo, lanternMat);
    lamp.position.set(14.2, 3.45, pz);
    pierGroup.add(post, lamp);
  }

  pierGroup.position.set(47.5, LAKE_CONFIG.waterY + 0.1, -35.5);
  pierGroup.rotation.y = 0.34;
  root.add(pierGroup);
}

function buildHilltopRuins(
  biome: BiomeConfig,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const stoneMat = createToonCanopyMaterial(biome.cliffColor, biome.isletCoreColor, 0.16);
  const crystalMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color(biome.isletCoreColor).multiplyScalar(1.85),
  });
  const colGeo = new THREE.CylinderGeometry(0.78, 0.96, 8.6, 10);
  const lintelGeo = new THREE.BoxGeometry(8.6, 1.25, 2.0);
  const plinthGeo = new THREE.CylinderGeometry(5.6, 6.6, 1.2, 12);
  const spireGeo = new THREE.OctahedronGeometry(1.5, 0);
  spireGeo.scale(0.6, 2.5, 0.6);
  disposables.push(stoneMat, crystalMat, colGeo, lintelGeo, plinthGeo, spireGeo);

  const sites: Array<{ x: number; z: number; yaw: number }> = [
    { x: -86, z: -84, yaw: 0.72 },
    { x: 8, z: -124, yaw: 0.05 },
    { x: -116, z: 26, yaw: -1.1 },
  ];
  for (const site of sites) {
    const y = getTerrainHeight(site.x, site.z);
    const grp = new THREE.Group();
    const plinth = new THREE.Mesh(plinthGeo, stoneMat);
    plinth.position.y = 0.3;
    plinth.receiveShadow = true;
    const colL = new THREE.Mesh(colGeo, stoneMat);
    colL.position.set(-3.2, 4.6, 0);
    colL.castShadow = true;
    const colR = new THREE.Mesh(colGeo, stoneMat);
    colR.position.set(3.2, 4.6, 0);
    colR.castShadow = true;
    const lintel = new THREE.Mesh(lintelGeo, stoneMat);
    lintel.position.set(0, 9.2, 0);
    lintel.castShadow = true;
    const beacon = new THREE.Mesh(spireGeo, crystalMat);
    beacon.position.set(0, 4.4, 0);
    grp.add(plinth, colL, colR, lintel, beacon);
    grp.position.set(site.x, y - 0.5, site.z);
    grp.rotation.y = site.yaw;
    root.add(grp);
  }
}
