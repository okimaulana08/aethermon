import * as THREE from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  float,
  floor,
  fract,
  max,
  mix,
  mx_noise_float,
  normalLocal,
  normalWorld,
  normalize,
  positionGeometry,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  step,
  time,
  uniform,
  vec3,
} from 'three/tsl';

let sharedGradientMap: THREE.DataTexture | null = null;

/** Shared 3-step cel-shading luminance ramp (balanced so highlights never blow out flat white). */
export function getThreeStepToonGradientMap(): THREE.DataTexture {
  if (sharedGradientMap) return sharedGradientMap;
  const data = new Uint8Array([92, 92, 92, 255, 174, 174, 174, 255, 238, 238, 238, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedGradientMap = tex;
  return tex;
}

export interface MonsterDissolveUniforms {
  uDissolve: THREE.UniformNode<'float'>;
  uHitFlash: THREE.UniformNode<'float'>;
  uDissolveColor: THREE.UniformNode<'color'>;
  uWingPhase: THREE.UniformNode<'float'>;
  uWingAmp: THREE.UniformNode<'float'>;
  uWingAxisX: THREE.UniformNode<'float'>;
  uWingXMin: THREE.UniformNode<'float'>;
  uWingXMax: THREE.UniformNode<'float'>;
  uWingMinY: THREE.UniformNode<'float'>;
  uWingHingeY: THREE.UniformNode<'float'>;
  uWingStartSpan: THREE.UniformNode<'float'>;
}

export function createMonsterDissolveUniforms(dissolveHex = '#38bdf8'): MonsterDissolveUniforms {
  return {
    uDissolve: uniform(0.0),
    uHitFlash: uniform(0.0),
    uDissolveColor: uniform(new THREE.Color(dissolveHex)),
    uWingPhase: uniform(0.0),
    uWingAmp: uniform(0.0),
    uWingAxisX: uniform(0.0),
    uWingXMin: uniform(0.14),
    uWingXMax: uniform(0.36),
    uWingMinY: uniform(0.36),
    uWingHingeY: uniform(0.5),
    uWingStartSpan: uniform(0.12),
  };
}

export interface MonsterToonMaterialOptions {
  colorHex?: string;
  map?: THREE.Texture | null;
  normalMap?: THREE.Texture | null;
  rimHex: string;
  rimStrength?: number;
  emissiveHex?: string;
  emissiveIntensity?: number;
  sharedUniforms: MonsterDissolveUniforms;
  enableWingFlap?: boolean;
}

/**
 * Opsi A — Strictly Guarded GPU Wingbeat Deformation:
 * Reads per-vertex `aWingWeight` computed by `buildStrictWingWeights` (guaranteed 0.0 on arms,
 * shoulders, hands, head & legs!). Uses a crisp, firm +/-18-22 deg stroke (never rubbery +/-48 deg!).
 */
function createWingFlapDisplacement(uniforms: MonsterDissolveUniforms) {
  const { uWingPhase, uWingAmp, uWingAxisX, uWingHingeY, uWingStartSpan } = uniforms;
  const gPos = positionGeometry;
  const spanCoord = mix(gPos.z, gPos.x, uWingAxisX);
  const sideSign = spanCoord.greaterThan(0.0).select(float(1.0), float(-1.0));
  const wingSpan = max(abs(spanCoord).sub(uWingStartSpan), 0.0);
  const wingMask = attribute('aWingWeight', 'float');

  // Firm, structured fantasy wingbeat (+/-19 deg with gentle tip lag — zero jellyfish elasticity!)
  const phase = uWingPhase.sub(wingSpan.mul(mix(1.25, 0.9, uWingAxisX)));
  const theta = sin(phase).mul(mix(0.34, 0.28, uWingAxisX));
  const c = cos(theta);
  const s = sin(theta);

  const dy = gPos.y.sub(uWingHingeY);
  const rotSpan = wingSpan.mul(c).sub(dy.mul(s));
  const rotDy = wingSpan.mul(s).add(dy.mul(c));

  const deltaSpan = rotSpan.sub(wingSpan).mul(sideSign);
  const deltaY = rotDy.sub(dy);
  const deltaDepth = cos(phase).mul(wingSpan).mul(mix(0.11, -0.09, uWingAxisX));

  const deltaX = mix(deltaDepth, deltaSpan, uWingAxisX);
  const deltaZ = mix(deltaSpan, deltaDepth, uWingAxisX);
  return vec3(deltaX, deltaY, deltaZ).mul(wingMask).mul(uWingAmp);
}

/**
 * Custom TSL Anime Cel-Shader Material Override:
 * - 3-step cel-shading (preserves original GLB albedo texture `map`)
 * - GPU Biological Wing-Flapping for winged GLB creatures (idle hover + aerial flight)
 * - Elemental Fresnel Rim Glow + Bottom-to-top Digital Cube & Wireframe Dissolve
 */
export function createMonsterToonMaterial(opts: MonsterToonMaterialOptions): THREE.MeshToonNodeMaterial {
  const mat = new THREE.MeshToonNodeMaterial({
    color: new THREE.Color(opts.colorHex ?? '#ffffff'),
    map: opts.map ?? null,
    normalMap: opts.normalMap ?? null,
    gradientMap: getThreeStepToonGradientMap(),
    alphaTest: 0.5,
  });

  const { uDissolve, uHitFlash, uDissolveColor } = opts.sharedUniforms;
  if (opts.enableWingFlap) {
    const wingOffset = createWingFlapDisplacement(opts.sharedUniforms);
    mat.positionNode = positionLocal.add(wingOffset);
  }

  // 1. Crisp Silhouette-Only Fresnel Rim Accent (tight pow 5.2 + subtle 0.16 so armor & textures stay razor-sharp!)
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const fresnel = pow(clamp(float(1.0).sub(max(dot(normalWorld, viewDir), 0.0)), 0.0, 1.0), 5.2);
  const rimGlow = color(opts.rimHex).mul(fresnel).mul(opts.rimStrength ?? 0.16);

  // 2. Digital Cube & Wireframe Dissolve Frontier (bottom-to-top)
  const cellPos = floor(positionLocal.mul(7.0)).div(7.0);
  const cellNoise = mx_noise_float(cellPos.mul(3.4).add(vec3(0.0, time.mul(0.8), 0.0)))
    .mul(0.5)
    .add(0.5);
  const heightNorm = clamp(positionLocal.y.mul(0.26).add(0.42), 0.0, 1.0);
  const dissolveMetric = heightNorm.mul(0.68).add(cellNoise.mul(0.32));

  const dissolveActive = smoothstep(0.005, 0.03, uDissolve);
  const keepMask = step(uDissolve, dissolveMetric);
  mat.opacityNode = float(1.0).sub(dissolveActive.mul(float(1.0).sub(keepMask)));

  const grid = fract(positionLocal.mul(7.0));
  const wireX = smoothstep(0.42, 0.49, abs(grid.x.sub(0.5)));
  const wireY = smoothstep(0.42, 0.49, abs(grid.y.sub(0.5)));
  const wireZ = smoothstep(0.42, 0.49, abs(grid.z.sub(0.5)));
  const wireframe = max(max(wireX, wireY), wireZ);

  const frontierBand = smoothstep(0.18, 0.0, abs(dissolveMetric.sub(uDissolve))).mul(dissolveActive);
  const digitalGlow = uDissolveColor
    .mul(frontierBand.mul(float(1.4).add(wireframe.mul(2.2))))
    .mul(2.4);

  // 3. Optional emissive core boost + hit flash
  const baseEmissive = opts.emissiveHex
    ? color(opts.emissiveHex).mul(opts.emissiveIntensity ?? 1.6)
    : vec3(0.0, 0.0, 0.0);
  const hitGlow = vec3(1.8, 1.75, 1.5).mul(uHitFlash);

  mat.emissiveNode = baseEmissive.add(rimGlow).add(digitalGlow).add(hitGlow);
  return mat;
}

/**
 * High-Fidelity Hybrid / Studio PBR Material for Arena & 3D Showcase:
 * Preserves authentic sculpted GLB PBR textures (albedo, normalMap, roughnessMap, metalnessMap,
 * aoMap, emissiveMap) with realistic IBL reflections, Opsi A guarded GPU wing-flap, grazing elemental
 * rim light, and (when `arenaEffects = true`) full Digital Cube Dissolve + Hit Flash!
 */
export function createMonsterStudioPbrMaterial(
  orig: THREE.MeshStandardMaterial | undefined,
  fallbackHex: string,
  rimHex: string,
  sharedUniforms: MonsterDissolveUniforms,
  enableWingFlap = false,
  arenaEffects = false,
): THREE.MeshStandardNodeMaterial {
  const hasMrMap = Boolean(orig?.roughnessMap || orig?.metalnessMap);
  const mat = new THREE.MeshStandardNodeMaterial({
    color: orig?.map ? new THREE.Color('#ffffff') : orig?.color ? orig.color.clone() : new THREE.Color(fallbackHex),
    map: orig?.map ?? null,
    normalMap: orig?.normalMap ?? null,
    roughnessMap: orig?.roughnessMap ?? null,
    metalnessMap: orig?.metalnessMap ?? null,
    aoMap: orig?.aoMap ?? null,
    emissiveMap: orig?.emissiveMap ?? null,
    emissive: orig?.emissive ? orig.emissive.clone() : new THREE.Color('#000000'),
    emissiveIntensity: orig?.emissiveMap ? Math.max(1.25, orig.emissiveIntensity ?? 1.0) : 0.0,
    roughness: hasMrMap ? (orig?.roughness ?? 1.0) : Math.min(0.68, Math.max(0.42, orig?.roughness ?? 0.54)),
    metalness: hasMrMap ? (orig?.metalness ?? 1.0) : Math.max(0.18, Math.min(0.48, orig?.metalness ?? 0.22)),
    alphaTest: arenaEffects ? 0.5 : (orig?.alphaTest ?? 0.0),
    transparent: Boolean(orig?.transparent),
    side: orig?.side ?? THREE.FrontSide,
  });

  if (enableWingFlap) {
    const wingOffset = createWingFlapDisplacement(sharedUniforms);
    mat.positionNode = positionLocal.add(wingOffset);
  }

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const fresnel = pow(clamp(float(1.0).sub(max(dot(normalWorld, viewDir), 0.0)), 0.0, 1.0), arenaEffects ? 4.2 : 5.0);
  const rimGlow = color(rimHex).mul(fresnel).mul(arenaEffects ? 0.28 : 0.08);

  if (arenaEffects) {
    const { uDissolve, uHitFlash, uDissolveColor } = sharedUniforms;
    const cellPos = floor(positionLocal.mul(7.0)).div(7.0);
    const cellNoise = mx_noise_float(cellPos.mul(3.4).add(vec3(0.0, time.mul(0.8), 0.0))).mul(0.5).add(0.5);
    const heightNorm = clamp(positionLocal.y.mul(0.26).add(0.42), 0.0, 1.0);
    const dissolveMetric = heightNorm.mul(0.68).add(cellNoise.mul(0.32));
    const dissolveActive = smoothstep(0.005, 0.03, uDissolve);
    const keepMask = step(uDissolve, dissolveMetric);
    mat.opacityNode = float(1.0).sub(dissolveActive.mul(float(1.0).sub(keepMask)));

    const grid = fract(positionLocal.mul(7.0));
    const wireframe = max(
      max(smoothstep(0.42, 0.49, abs(grid.x.sub(0.5))), smoothstep(0.42, 0.49, abs(grid.y.sub(0.5)))),
      smoothstep(0.42, 0.49, abs(grid.z.sub(0.5))),
    );
    const frontierBand = smoothstep(0.18, 0.0, abs(dissolveMetric.sub(uDissolve))).mul(dissolveActive);
    const digitalGlow = uDissolveColor.mul(frontierBand.mul(float(1.4).add(wireframe.mul(2.2)))).mul(2.4);
    const hitGlow = vec3(1.85, 1.78, 1.55).mul(uHitFlash);
    mat.emissiveNode = rimGlow.add(digitalGlow).add(hitGlow);
  } else {
    mat.emissiveNode = rimGlow;
  }
  return mat;
}

/**
 * Inverted-Hull Cel-Outline Material (razor-thin silhouette with polygonOffset to prevent armpit tears).
 * Flaps & dissolves in exact lockstep with the main monster mesh.
 */
export function createMonsterOutlineMaterial(
  sharedUniforms: MonsterDissolveUniforms,
  thickness = 0.0085,
  inkHex = '#090d18',
  enableWingFlap = false,
): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color(inkHex),
    side: THREE.BackSide,
    alphaTest: 0.5,
    polygonOffset: true,
    polygonOffsetFactor: 3,
    polygonOffsetUnits: 3,
  });

  const { uDissolve } = sharedUniforms;
  const basePos = enableWingFlap ? positionLocal.add(createWingFlapDisplacement(sharedUniforms)) : positionLocal;
  mat.positionNode = basePos.add(normalLocal.mul(thickness));

  const cellPos = floor(positionLocal.mul(7.0)).div(7.0);
  const cellNoise = mx_noise_float(cellPos.mul(3.4)).mul(0.5).add(0.5);
  const heightNorm = clamp(positionLocal.y.mul(0.26).add(0.42), 0.0, 1.0);
  const dissolveMetric = heightNorm.mul(0.68).add(cellNoise.mul(0.32));
  const dissolveActive = smoothstep(0.005, 0.03, uDissolve);
  const keepMask = step(uDissolve, dissolveMetric);

  mat.opacityNode = float(1.0).sub(dissolveActive.mul(float(1.0).sub(keepMask)));
  return mat;
}
