import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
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
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { BiomeConfig } from '../../types/arena';
import { ARENA_CONSTANTS } from '../biomes';

export interface GrassShaderBundle {
  material: THREE.MeshStandardNodeMaterial;
  uPlayerPos: THREE.UniformNode<'vec3'>;
  uShockOrigin: THREE.UniformNode<'vec3'>;
  uShockRadius: THREE.UniformNode<'float'>;
  uShockStrength: THREE.UniformNode<'float'>;
}

export interface ForcefieldShaderBundle {
  material: THREE.MeshBasicNodeMaterial;
  uPlayerPos: THREE.UniformNode<'vec3'>;
}

export interface ScorchDecalBundle {
  material: THREE.MeshBasicNodeMaterial;
  uAge: THREE.UniformNode<'float'>;
  uCrackColor: THREE.UniformNode<'color'>;
}

export function createIslandGroundMaterial(biome: BiomeConfig): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: 0.88,
    metalness: 0.05,
  });

  const xz = positionWorld.xz;
  const dist = length(xz);
  const patchNoise = mx_noise_float(vec3(xz.mul(0.045), 0.5)).mul(0.5).add(0.5);
  // Zelda-style sweeping moving giant cloud shadows drifting softly across rolling hills & sanctuary!
  const cloudRaw = mx_noise_float(vec3(xz.mul(0.011).add(vec2(time.mul(0.036), time.mul(0.02))), 2.3)).mul(0.5).add(0.5);
  const cloudShadow = mix(float(0.76), float(1.06), smoothstep(0.22, 0.74, cloudRaw));

  const base = color(biome.groundBaseColor);
  const accent = color(biome.groundAccentColor);
  const baseMix = mix(base, accent, patchNoise.mul(0.54)).mul(cloudShadow);

  const innerRing = smoothstep(0.65, 0.12, abs(dist.sub(13.6)));
  const outerRing = smoothstep(1.4, 0.22, abs(dist.sub(float(ARENA_CONSTANTS.CAGE_RADIUS - 1.5))));
  const ringMask = max(innerRing.mul(0.55), outerRing.mul(0.7));

  // Height & slope-aware alpine blending: sandy pebble shoreline around lake + rocky cliff striations on hills
  const elevY = positionWorld.y;
  const slopeCliff = smoothstep(0.86, 0.56, normalWorld.y);
  const highRidgeRock = smoothstep(11.5, 18.5, elevY).mul(0.45);
  const rockMask = clamp(max(slopeCliff, highRidgeRock), 0.0, 0.92);
  const strata = mx_noise_float(vec3(xz.mul(0.08), elevY.mul(0.32))).mul(0.24).add(0.88);
  const cliffTone = color(biome.cliffColor).mul(strata);

  if (biome.id === 'SEC_03') {
    const gridUv = fract(xz.mul(0.14));
    const lineX = smoothstep(0.465, 0.495, abs(gridUv.x.sub(0.5)));
    const lineZ = smoothstep(0.465, 0.495, abs(gridUv.y.sub(0.5)));
    const grid = max(lineX, lineZ).mul(0.8);
    mat.colorNode = mix(mix(base, accent, patchNoise.mul(0.14)), cliffTone, rockMask.mul(0.65));
    mat.emissiveNode = accent.mul(max(grid, ringMask)).mul(0.95);
  } else if (biome.id === 'SEC_02') {
    const veinNoise = abs(mx_noise_float(vec3(xz.mul(0.1), 2.1)));
    const veins = smoothstep(0.085, 0.015, veinNoise);
    const pulse = sin(time.mul(1.8).add(dist.mul(0.08))).mul(0.25).add(0.75);
    mat.colorNode = mix(baseMix, cliffTone, rockMask.mul(0.75));
    mat.emissiveNode = accent.mul(max(veins.mul(pulse), ringMask)).mul(1.05);
  } else {
    // SEC_01: Concentric Ancient Sanctuary Stonework + Warm Sandy Lake Beach + Sunlit Meadow & Mountain Rock
    const ang = atan(xz.y, xz.x);
    const radialRing = fract(dist.mul(0.42));
    const ringSeam = smoothstep(0.45, 0.495, abs(radialRing.sub(0.5)));
    const sectorCount = float(12.0);
    const arcUv = fract(ang.mul(sectorCount.div(6.28318)).add(dist.mul(0.12)));
    const arcSeam = smoothstep(0.455, 0.495, abs(arcUv.sub(0.5)));
    const stoneGrain = mx_noise_float(vec3(xz.mul(0.48), 2.7)).mul(0.5).add(0.5);
    const mossCrevice = max(ringSeam, arcSeam);

    const stoneTone = mix(color('#dfd2b5'), color('#bcae91'), stoneGrain.mul(0.7));
    const sanctuaryStone = mix(stoneTone, color('#486b3e'), mossCrevice.mul(0.62));

    const courtyardMask = smoothstep(14.6, 11.4, dist);
    const walkwayX = smoothstep(3.2, 1.9, abs(xz.x)).mul(smoothstep(36.0, 12.0, dist));
    const walkwayZ = smoothstep(3.2, 1.9, abs(xz.y)).mul(smoothstep(36.0, 12.0, dist));
    // Winding stone flagstone trail leading directly from the East Courtyard to the Wooden Lake Pier (47.5, -35.5)
    const pA = vec2(18.0, -3.0);
    const pB = vec2(48.0, -35.5);
    const seg = pB.sub(pA);
    const segT = clamp(dot(xz.sub(pA), seg).div(dot(seg, seg)), 0.0, 1.0);
    const curveShift = sin(segT.mul(3.14159)).mul(3.6);
    const pathPt = pA.add(seg.mul(segT)).add(vec2(curveShift.mul(0.55), curveShift.mul(0.85)));
    const lakeTrail = smoothstep(2.6, 1.35, length(xz.sub(pathPt))).mul(0.82);
    const pavedMask = max(courtyardMask, max(max(walkwayX, walkwayZ).mul(0.78), lakeTrail));

    // Warm sandy beach & wet lakeside pebbles STRICTLY hugging the Lake shoreline (never spilling across outer meadows!)
    const lakeDist = length(xz.sub(vec2(84.0, -48.0)));
    const nearLakeShore = smoothstep(50.0, 38.0, lakeDist);
    const beachMask = smoothstep(0.95, -0.25, elevY).mul(nearLakeShore);
    const wetBedMask = smoothstep(-0.2, -1.6, elevY);
    const beachTone = mix(color('#d8c69b'), color('#6b7a6e'), wetBedMask);

    const meadowWithBeach = mix(baseMix, beachTone, beachMask);
    const meadowWithHills = mix(meadowWithBeach, cliffTone, rockMask);
    mat.colorNode = mix(meadowWithHills, sanctuaryStone, pavedMask);
    mat.emissiveNode = color('#38bdf8').mul(innerRing).mul(0.32);
  }

  return mat;
}

export function createReactiveGrassMaterial(biome: BiomeConfig): GrassShaderBundle {
  const mat = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.02,
  });

  const uPlayerPos = uniform(new THREE.Vector3(0, 12, 0));
  const uShockOrigin = uniform(new THREE.Vector3(0, 0, 0));
  const uShockRadius = uniform(0.0);
  const uShockStrength = uniform(0.0);

  const bladeInfo = attribute('aBladeInfo', 'vec4');
  const bladeX = bladeInfo.x;
  const bladeZ = bladeInfo.y;
  const rotY = bladeInfo.z;
  const seed = bladeInfo.w;

  const bladeUv = uv();
  const bendMask = pow(bladeUv.y, 1.55);

  const wavePhase = mx_noise_float(
    vec3(bladeX.mul(0.045).add(time.mul(0.55)), bladeZ.mul(0.045).add(time.mul(0.32)), 0.7),
  );
  const fineFlutter = mx_noise_float(
    vec3(bladeX.mul(0.14).sub(time.mul(1.1)), bladeZ.mul(0.14).add(time.mul(0.8)), seed),
  );
  const windWorldX = wavePhase.mul(0.52).add(fineFlutter.mul(0.18)).add(0.16);
  const windWorldZ = wavePhase.mul(0.3).sub(fineFlutter.mul(0.14));

  const toPlayerX = bladeX.sub(uPlayerPos.x);
  const toPlayerZ = bladeZ.sub(uPlayerPos.z);
  const playerDist = max(length(vec2(toPlayerX, toPlayerZ)), 0.001);
  const altMask = smoothstep(6.5, 1.5, uPlayerPos.y);
  const playerRadiusMask = smoothstep(9.0, 1.0, playerDist);
  const partStrength = altMask.mul(playerRadiusMask).mul(1.85);
  const partWorldX = toPlayerX.div(playerDist).mul(partStrength);
  const partWorldZ = toPlayerZ.div(playerDist).mul(partStrength);

  const toShockX = bladeX.sub(uShockOrigin.x);
  const toShockZ = bladeZ.sub(uShockOrigin.z);
  const shockDist = max(length(vec2(toShockX, toShockZ)), 0.001);
  const ringMask = smoothstep(7.5, 0.0, abs(shockDist.sub(uShockRadius))).mul(uShockStrength);
  const shockWorldX = toShockX.div(shockDist).mul(ringMask).mul(2.4);
  const shockWorldZ = toShockZ.div(shockDist).mul(ringMask).mul(2.4);

  const bendScale = biome.id === 'SEC_02' ? 0.14 : 1.0;
  const totalWorldX = windWorldX.add(partWorldX).add(shockWorldX).mul(bendScale);
  const totalWorldZ = windWorldZ.add(partWorldZ).add(shockWorldZ).mul(bendScale);

  const c = cos(rotY);
  const s = sin(rotY);
  const localDx = totalWorldX.mul(c).sub(totalWorldZ.mul(s));
  const localDz = totalWorldX.mul(s).add(totalWorldZ.mul(c));

  const pushMag = clamp(length(vec2(totalWorldX, totalWorldZ)), 0.0, 2.2);
  const bentY = max(float(0.02), positionLocal.y.sub(pushMag.mul(0.24).mul(bendMask)));

  mat.positionNode = vec3(
    positionLocal.x.add(localDx.mul(bendMask)),
    bentY,
    positionLocal.z.add(localDz.mul(bendMask)),
  );

  const baseCol = color(biome.grassBaseColor);
  const tipCol = color(biome.grassTipColor);
  const glowCol = color(biome.grassGlowColor);
  const windSheen = smoothstep(0.05, 0.65, wavePhase).mul(smoothstep(0.35, 1.0, bladeUv.y));
  const patchTint = mx_noise_float(vec3(bladeX.mul(0.03), bladeZ.mul(0.03), 3.1)).mul(0.5).add(0.5);

  // Small-Magic lush meadow palette: deep rich base occlusion -> vibrant emerald blade -> golden-sunlit straw blade accents!
  const bladeGrad = smoothstep(0.02, 0.86, bladeUv.y);
  const greenBlade = mix(baseCol, tipCol, bladeGrad);
  const goldAccent = biome.id === 'SEC_01'
    ? mix(greenBlade, glowCol, bladeUv.x.mul(smoothstep(0.25, 0.92, bladeUv.y)).mul(0.72))
    : greenBlade;
  const meadowColor = mix(goldAccent, glowCol, windSheen.mul(biome.id === 'SEC_01' ? 0.34 : 0.2));
  // Synchronized sweeping cloud shadow matching terrain hills so grass & hills breathe together!
  const grassCloud = mx_noise_float(vec3(vec2(bladeX, bladeZ).mul(0.011).add(vec2(time.mul(0.036), time.mul(0.02))), 2.3)).mul(0.5).add(0.5);
  const grassCloudMul = mix(float(0.78), float(1.06), smoothstep(0.22, 0.74, grassCloud));
  mat.colorNode = meadowColor.mul(patchTint.mul(0.22).add(0.88)).mul(grassCloudMul);

  const pulse =
    biome.grassPulseSpeed > 0
      ? sin(time.mul(biome.grassPulseSpeed).add(seed.mul(6.2831))).mul(0.35).add(0.65)
      : float(1.0);
  mat.emissiveNode = glowCol
    .mul(smoothstep(0.35, 0.98, bladeUv.y))
    .mul(biome.grassGlowStrength)
    .mul(pulse);

  return { material: mat, uPlayerPos, uShockOrigin, uShockRadius, uShockStrength };
}

/** Procedural furrowed bark + mossy base TSL material for sculpted tree trunks. */
export function createTreeBarkMaterial(trunkHex: string): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0.02 });
  const furrow = mx_noise_float(vec3(positionWorld.x.mul(3.4), positionWorld.y.mul(0.9), positionWorld.z.mul(3.4)))
    .mul(0.25)
    .add(0.85);
  const baseMoss = smoothstep(1.8, 0.1, positionWorld.y).mul(0.35);
  mat.colorNode = mix(color(trunkHex).mul(furrow), color('#3b5d33'), baseMoss);
  return mat;
}

/**
 * Procedural Alpha-Cutout Botanical Leaf-Cluster Card Shader (Zero external PNGs!):
 * - Sculpts a 6-lobe organic leafy sprig silhouette via polar scallop SDF + fine leaf-edge noise
 * - Crisp Z-buffered alphaTest cutout (real sky & branch gaps peeking through dappled foliage!)
 * - Organic per-leaf wind flutter + warm sunlit crown top / cool deep interior shadow + backlit glow
 */
export function createBotanicalLeafMaterial(
  baseHex: string,
  sunlitHex: string,
  rimHex: string,
): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.02,
    alphaTest: 0.46,
  });

  // Per-leaf card wind shimmer
  const vUv = uv();
  const flutter = sin(
    time.mul(2.8).add(positionWorld.x.mul(0.45)).add(positionWorld.z.mul(0.35)).add(vUv.x.mul(3.0)),
  );
  const swayMask = smoothstep(4.2, 8.6, positionLocal.y);
  mat.positionNode = positionLocal.add(
    vec3(flutter.mul(0.18).mul(swayMask), flutter.mul(0.06).mul(swayMask), flutter.mul(0.12).mul(swayMask)),
  );

  // Procedural 6-leaf botanical cluster mask in UV space (0..1 -> -1..1)
  const p = vUv.sub(0.5).mul(2.0);
  const r = length(p);
  const ang = atan(p.y, p.x);
  const leafPetals = sin(ang.mul(6.0)).mul(0.16).add(cos(ang.mul(3.0).add(0.8)).mul(0.1));
  const detailNoise = mx_noise_float(vec3(p.x.mul(4.6), p.y.mul(4.6), positionWorld.x.mul(0.5))).mul(0.18);
  const leafMask = smoothstep(0.92, 0.48, r.sub(leafPetals).sub(detailNoise));

  const crownHeight = smoothstep(4.6, 8.4, positionLocal.y);
  const dapple = mx_noise_float(positionWorld.mul(0.55)).mul(0.5).add(0.5);
  const leafVein = smoothstep(0.78, 0.15, r).mul(0.14);

  const deepShade = color(baseHex).mul(0.58);
  const midLeaf = color(baseHex);
  const sunLeaf = color(sunlitHex);
  const crownMix = mix(deepShade, mix(midLeaf, sunLeaf, smoothstep(0.25, 0.88, crownHeight.add(dapple.mul(0.32)))), smoothstep(0.1, 0.82, crownHeight.add(dapple.mul(0.25))));

  mat.colorNode = crownMix.mul(float(0.94).add(leafVein));
  mat.opacityNode = leafMask;

  // Warm backlit subsurface translucency on sunlit leaf edges
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const fresnel = pow(clamp(float(1.0).sub(abs(dot(normalWorld, viewDir))), 0.0, 1.0), 2.4);
  mat.emissiveNode = color(rimHex).mul(fresnel).mul(crownHeight.mul(0.45).add(0.12)).mul(0.36);
  return mat;
}

export function createToonCanopyMaterial(
  baseHex: string,
  rimHex: string,
  rimStrength = 0.45,
): THREE.MeshToonNodeMaterial {
  const mat = new THREE.MeshToonNodeMaterial({ color: new THREE.Color(baseHex) });
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const fresnel = pow(clamp(float(1.0).sub(max(dot(normalWorld, viewDir), 0.0)), 0.0, 1.0), 3.0);
  mat.emissiveNode = color(rimHex).mul(fresnel).mul(rimStrength);
  return mat;
}

/**
 * Soft Volumetric-Style Procedural FBM Cumulus Cloud Shader (ZERO hard rock polygons!):
 * Multi-octave scrolling FBM sculpts feathery flat-bottomed clouds with warm sunlit ivory tops
 * and luminous atmospheric sky-blue shadow bellies.
 */
export function createVolumetricCloudMaterial(biome: BiomeConfig): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const vUv = uv();
  const p = vUv.sub(0.5).mul(2.0);
  // Wide flat-bottomed cumulus cloud envelope
  const shaped = vec2(p.x.mul(0.82), p.y.sub(0.06).mul(1.22));
  const radial = length(shaped);
  const flatBottom = smoothstep(-0.62, -0.18, p.y);

  const n1 = mx_noise_float(vec3(p.x.mul(2.2).add(time.mul(0.035)), p.y.mul(2.4), positionWorld.x.mul(0.015)));
  const n2 = mx_noise_float(vec3(p.x.mul(4.8).sub(time.mul(0.05)), p.y.mul(4.8), positionWorld.z.mul(0.015)));
  const n3 = mx_noise_float(vec3(p.x.mul(9.2), p.y.mul(9.2), 2.4));
  const fbm = n1.mul(0.55).add(n2.mul(0.3)).add(n3.mul(0.15));

  const boxEdgeFade = smoothstep(0.98, 0.72, max(abs(p.x), abs(p.y)));
  const density = smoothstep(0.96, 0.22, radial.sub(fbm.mul(0.45))).mul(flatBottom).mul(boxEdgeFade);

  // Volumetric top-sunlit vs soft cool-shadow belly shading
  const sunLift = clamp(p.y.mul(0.65).add(0.45).add(n1.mul(0.32)), 0.0, 1.0);
  const shadowCol =
    biome.id === 'SEC_01' ? color('#9ec4e6') : biome.id === 'SEC_02' ? color('#6e2518') : color('#2c1c59');
  const litCol =
    biome.id === 'SEC_01' ? color('#fffef8') : biome.id === 'SEC_02' ? color('#ffb570') : color('#b794f4');

  mat.colorNode = mix(shadowCol, litCol, smoothstep(0.18, 0.85, sunLift));
  mat.opacityNode = clamp(density.mul(biome.id === 'SEC_01' ? 0.82 : 0.68), 0.0, 0.86);
  return mat;
}

/** Scrolling glowing Aether Waterfall energy cascade material. */
export function createWaterfallMaterial(hexColor: string): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const vUv = uv();
  const flow1 = mx_noise_float(vec3(vUv.x.mul(7.0), vUv.y.mul(5.0).add(time.mul(2.4)), 1.0));
  const flow2 = mx_noise_float(vec3(vUv.x.mul(14.0), vUv.y.mul(9.0).add(time.mul(3.8)), 3.2));
  const foam = smoothstep(0.15, 0.72, flow1.mul(0.6).add(flow2.mul(0.4)).add(0.35));
  const edgeFade = smoothstep(0.0, 0.16, vUv.x).mul(smoothstep(1.0, 0.84, vUv.x));
  const endFade = smoothstep(0.0, 0.25, vUv.y).mul(smoothstep(1.0, 0.9, vUv.y));

  mat.colorNode = mix(color(hexColor), color('#f0f9ff'), foam.mul(0.75)).mul(1.15);
  mat.opacityNode = clamp(edgeFade.mul(endFade).mul(foam.mul(0.55).add(0.32)), 0.0, 0.88);
  return mat;
}

export function createForcefieldMaterial(hexColor: string): ForcefieldShaderBundle {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const uPlayerPos = uniform(new THREE.Vector3(0, 12, 0));
  const distToPlayer = length(positionWorld.sub(uPlayerPos));
  const localProximity = smoothstep(18.0, 2.5, distToPlayer);
  const playerRadial = length(uPlayerPos.xz);
  const edgeActivation = smoothstep(ARENA_CONSTANTS.CAGE_RADIUS - 10.0, ARENA_CONSTANTS.CAGE_RADIUS - 2.0, playerRadial);

  const p = uv().mul(vec2(72.0, 14.0));
  const rowShift = fract(p.y.mul(0.5)).greaterThan(0.5).select(float(0.5), float(0.0));
  const cell = fract(vec2(p.x.add(rowShift), p.y)).sub(0.5);
  const hexMetric = max(abs(cell.x).mul(1.15).add(abs(cell.y).mul(0.5)), abs(cell.y));
  const hexLine = smoothstep(0.41, 0.48, hexMetric);

  const scan = sin(positionWorld.y.mul(1.2).sub(time.mul(4.5))).mul(0.25).add(0.75);
  const verticalFade = smoothstep(0.0, 0.08, uv().y).mul(smoothstep(1.0, 0.85, uv().y));
  const alpha = localProximity.mul(edgeActivation).mul(verticalFade).mul(hexLine.mul(0.85).add(0.15)).mul(scan);

  mat.colorNode = color(hexColor).mul(1.45);
  mat.opacityNode = clamp(alpha, 0.0, 0.88);
  return { material: mat, uPlayerPos };
}

export function createScorchDecalMaterial(initialHex: string): ScorchDecalBundle {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const uAge = uniform(ARENA_CONSTANTS.DECAL_LIFETIME_SEC);
  const uCrackColor = uniform(new THREE.Color(initialHex));

  const centered = uv().sub(0.5).mul(2.0);
  const r = length(centered);
  const n1 = mx_noise_float(vec3(centered.mul(3.8), 1.4));
  const n2 = abs(mx_noise_float(vec3(centered.mul(9.2), 4.8)));

  const scorchMask = smoothstep(0.95, 0.22, r.add(n1.mul(0.24)));
  const crackMask = smoothstep(0.13, 0.02, n2).mul(smoothstep(0.86, 0.14, r));
  const ringEdge = smoothstep(0.14, 0.0, abs(r.sub(0.68).add(n1.mul(0.12))));

  const life = clamp(float(1.0).sub(uAge.div(ARENA_CONSTANTS.DECAL_LIFETIME_SEC)), 0.0, 1.0);
  const glowIntensity = pow(life, 0.75).mul(1.85);

  const darkCore = vec3(0.05, 0.04, 0.05);
  const emissiveCracks = uCrackColor.mul(max(crackMask, ringEdge.mul(0.6))).mul(glowIntensity);

  mat.colorNode = darkCore.add(emissiveCracks);
  mat.opacityNode = clamp(max(scorchMask.mul(0.8), crackMask).mul(life), 0.0, 1.0);
  return { material: mat, uAge, uCrackColor };
}

/** Crystal glass-clear TSL reflective water canal with dancing underwater caustics framing the courtyard. */
export function createWaterPoolMaterial(biome: BiomeConfig): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.1, metalness: 0.28, transparent: true, opacity: 0.86 });
  const xz = positionWorld.xz;
  const r1 = mx_noise_float(vec3(xz.mul(0.65).add(time.mul(0.45)), 1.2)).abs();
  const r2 = mx_noise_float(vec3(xz.mul(1.15).sub(time.mul(0.62)), 3.8)).abs();
  const caustic = smoothstep(0.22, 0.02, r1.add(r2).mul(0.5));
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const fresnel = pow(clamp(float(1.0).sub(max(dot(normalWorld, viewDir), 0.0)), 0.0, 1.0), 3.2);
  const deep = biome.id === 'SEC_02' ? color('#9a3412') : biome.id === 'SEC_03' ? color('#251d69') : color('#075985');
  const shallow = biome.id === 'SEC_02' ? color('#f97316') : biome.id === 'SEC_03' ? color('#38bdf8') : color('#1fc8db');
  const body = mix(deep, shallow, clamp(fresnel.mul(0.62).add(0.25), 0.0, 1.0));
  mat.colorNode = body.add(color('#e0f9ff').mul(caustic).mul(0.45));
  mat.emissiveNode = color(biome.id === 'SEC_02' ? '#fb923c' : '#7dd3fc').mul(caustic).mul(0.42);
  return mat;
}
