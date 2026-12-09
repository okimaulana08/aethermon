import * as THREE from 'three/webgpu';
import {
  clamp,
  float,
  length,
  mix,
  normalize,
  pass,
  screenUV,
  sin,
  smoothstep,
  time,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { GraphicsQuality, TimeOfDayMood } from '../../types/arena';
import { ARENA_CONSTANTS } from '../biomes';

export interface PostProcessBundle {
  pipeline: THREE.RenderPipeline;
  uImpactPulse: THREE.UniformNode<'float'>;
  uSunScreenPos: THREE.UniformNode<'vec2'>;
  uGodRayStrength: THREE.UniformNode<'float'>;
  uGodRayColor: THREE.UniformNode<'color'>;
}

const TMP_SUN_DIR = new THREE.Vector3();
const TMP_SUN_WORLD = new THREE.Vector3();
const TMP_CAM_FWD = new THREE.Vector3();

/**
 * Pure WebGPU TSL Cinematic Post-Processing Pipeline:
 * - Calibrated HDR Bloom on magic cores, beams, sun & crystals
 * - Volumetric Screen-Space Sun/Moon God-Rays shining through Pine & Oak foliage (Small Magic style!)
 * - Dynamic Radial Heat-Haze Air Refraction + Chromatic Aberration Shockwave + Vignette on Heavy Impacts
 */
export function createArenaPostProcessPipeline(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): PostProcessBundle {
  const pipeline = new THREE.RenderPipeline(renderer);
  const uImpactPulse = uniform(0.0);
  const uSunScreenPos = uniform(new THREE.Vector2(0.75, 0.2));
  const uGodRayStrength = uniform(0.0);
  const uGodRayColor = uniform(new THREE.Color('#fff1c4'));

  const scenePass = pass(scene, camera);
  const sceneTex = scenePass.getTextureNode('output');
  const bloomPass = bloom(
    sceneTex,
    ARENA_CONSTANTS.BLOOM_STRENGTH,
    ARENA_CONSTANTS.BLOOM_RADIUS,
    ARENA_CONSTANTS.BLOOM_THRESHOLD,
  );

  // 1. Radial Shockwave Heat-Haze Air Refraction + Chromatic Aberration Split driven by uImpactPulse
  const delta = screenUV.sub(vec2(0.5, 0.5));
  const edgeDist = length(delta.mul(2.0));
  const radialDir = normalize(delta.add(vec2(0.0001, 0.0001)));
  const heatRipple = sin(edgeDist.mul(18.0).sub(time.mul(26.0)))
    .mul(smoothstep(0.06, 0.44, edgeDist))
    .mul(smoothstep(1.38, 0.42, edgeDist));
  const refractUv = clamp(
    screenUV.add(radialDir.mul(heatRipple.mul(uImpactPulse).mul(0.011))),
    0.002,
    0.998,
  );

  const splitOffset = delta.mul(uImpactPulse.mul(0.015).mul(smoothstep(0.16, 1.15, edgeDist)));
  const rSample = sceneTex.sample(clamp(refractUv.add(splitOffset), 0.002, 0.998)).r;
  const gSample = sceneTex.sample(refractUv).g;
  const bSample = sceneTex.sample(clamp(refractUv.sub(splitOffset), 0.002, 0.998)).b;
  const splitRgb = vec3(rSample, gSample, bSample);
  const baseRgb = mix(sceneTex.rgb, splitRgb, smoothstep(0.015, 0.22, uImpactPulse));

  // 2. Screen-Space Volumetric Sun / Moon Crepuscular God-Rays (8-tap radial occlusion shaft march)
  const toSun = uSunScreenPos.sub(screenUV);
  const sunDist = length(toSun);
  let rayAccum: THREE.Node<'float'> = float(0.0);
  const tapFractions = [0.1, 0.22, 0.34, 0.46, 0.58, 0.7, 0.82, 0.94];
  for (let i = 0; i < tapFractions.length; i++) {
    const f = tapFractions[i];
    const tapUv = clamp(screenUV.add(toSun.mul(f)), 0.002, 0.998);
    const tapCol = sceneTex.sample(tapUv).rgb;
    const tapLum = tapCol.r.mul(0.299).add(tapCol.g.mul(0.587)).add(tapCol.b.mul(0.114));
    // Only bright open sky / sun disc pixels cast shafts through dark silhouetted tree crowns
    const skyOpen = smoothstep(0.76, 1.25, tapLum);
    const weight = (1.0 - f * 0.55) / tapFractions.length;
    rayAccum = rayAccum.add(skyOpen.mul(weight));
  }
  const radialFalloff = smoothstep(0.92, 0.05, sunDist);
  const godRays = uGodRayColor.mul(rayAccum).mul(radialFalloff).mul(uGodRayStrength);

  const impactVig = float(1.0).sub(smoothstep(0.55, 1.45, edgeDist).mul(uImpactPulse).mul(0.32));
  const impactContrast = float(1.0).add(uImpactPulse.mul(0.18));
  pipeline.outputNode = baseRgb.add(bloomPass.rgb).add(godRays).mul(impactVig).mul(impactContrast);

  return { pipeline, uImpactPulse, uSunScreenPos, uGodRayStrength, uGodRayColor };
}

/** Projects live Sun/Moon vector into screen UV for volumetric crepuscular rays & decays impact pulse. */
export function updatePostProcessBundle(
  bundle: PostProcessBundle | null,
  camera: THREE.PerspectiveCamera,
  sunLight: THREE.DirectionalLight | null,
  timeOfDay: TimeOfDayMood,
  dt: number,
): void {
  if (!bundle) return;
  bundle.uImpactPulse.value *= Math.exp(-6.2 * dt);

  if (!sunLight) {
    bundle.uGodRayStrength.value = 0;
    return;
  }

  TMP_SUN_DIR.copy(sunLight.position).normalize();
  camera.getWorldDirection(TMP_CAM_FWD);
  const facingSun = TMP_CAM_FWD.dot(TMP_SUN_DIR);

  if (facingSun <= 0.18) {
    bundle.uGodRayStrength.value *= Math.exp(-8.0 * dt);
    return;
  }

  TMP_SUN_WORLD.copy(camera.position).addScaledVector(TMP_SUN_DIR, 400);
  TMP_SUN_WORLD.project(camera);
  // WebGPU screenUV origin (0,0) is top-left, so flip projected NDC Y
  const su = TMP_SUN_WORLD.x * 0.5 + 0.5;
  const sv = 0.5 - TMP_SUN_WORLD.y * 0.5;
  bundle.uSunScreenPos.value.set(su, sv);

  const onScreenFade = Math.max(
    0,
    1 - Math.hypot((su - 0.5) * 1.15, (sv - 0.5) * 1.15) * 0.85,
  );
  const angleFade = Math.min(1, (facingSun - 0.18) / 0.55);
  const moodScale = timeOfDay === 'sunset' ? 0.44 : timeOfDay === 'night' ? 0.22 : 0.34;
  const targetStrength = angleFade * onScreenFade * moodScale;
  bundle.uGodRayStrength.value += (targetStrength - bundle.uGodRayStrength.value) * Math.min(1, dt * 8.0);

  const targetHex =
    timeOfDay === 'sunset' ? '#ffae5c' : timeOfDay === 'night' ? '#b8d4ff' : '#fff3c4';
  bundle.uGodRayColor.value.set(targetHex);
}

/** Applies High (60 FPS crisp) vs Ultra (max DPR + 2048 shadows) quality settings live. */
export function applyGraphicsQuality(
  renderer: THREE.WebGPURenderer,
  sunLight: THREE.DirectionalLight | null,
  quality: GraphicsQuality,
): void {
  const maxDpr = quality === 'ultra' ? 2.0 : 1.35;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
  if (sunLight) {
    const mapSize = quality === 'ultra' ? 2048 : 1024;
    if (sunLight.shadow.mapSize.x !== mapSize) {
      sunLight.shadow.mapSize.set(mapSize, mapSize);
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
    }
  }
}
