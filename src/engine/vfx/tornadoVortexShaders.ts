import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  float,
  length,
  mix,
  mx_noise_float,
  normalWorld,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  time,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { ElementType } from '../../types/arena';
import { getVfxTextureAtlas } from './vfxTextureAtlas';

interface TornadoElementPalette {
  smokeDark: string;
  smokeLit: string;
  midGlow: string;
  hotCore: string;
  cloudUnderGlow: string;
}

const TORNADO_PALETTES: Record<ElementType, TornadoElementPalette> = {
  Fire: {
    smokeDark: '#1b110f',
    smokeLit: '#613322',
    midGlow: '#f97316',
    hotCore: '#fffbeb',
    cloudUnderGlow: '#ff6b1a',
  },
  Thunder: {
    smokeDark: '#14243b',
    smokeLit: '#4b769e',
    midGlow: '#38bdf8',
    hotCore: '#f0f9ff',
    cloudUnderGlow: '#67d2ff',
  },
  Dark: {
    smokeDark: '#07020d',
    smokeLit: '#2c0f4d',
    midGlow: '#a855f7',
    hotCore: '#f5d0fe',
    cloudUnderGlow: '#d946ef',
  },
};

/** Computes synchronized living S-Curve twister sway displacement for unit-height (`y in 0..1`) funnel geometry. */
function buildSCurveWhipDisplacement(yNorm: THREE.Node<'float'>, swayAmp: number): THREE.Node<'vec3'> {
  const flex = smoothstep(0.02, 0.28, yNorm).mul(float(1.0).sub(yNorm.mul(0.22)));
  const whipX = sin(time.mul(3.4).sub(yNorm.mul(5.0))).mul(swayAmp).mul(flex);
  const whipZ = cos(time.mul(2.85).sub(yNorm.mul(4.4))).mul(swayAmp * 0.85).mul(flex);
  const pulse = sin(time.mul(7.5).sub(yNorm.mul(10.0))).mul(0.08).mul(flex);
  return vec3(whipX.add(pulse), float(0.0), whipZ);
}

/**
 * Real 3D S-Curve Whipping Tornado Funnel Wall & Inner Core Shader:
 * - Samples AI-painted `tornado_vortex_wall.jpg` with dual phase-shifted upward spiral UVs (zero seam!)
 * - Outer wall uses NormalBlending so dark storm-cloud/ash bands create true AAA volume & silhouette contrast
 * - Inner heart drives blinding white-hot fire / electric cyan surge / pitch-black abyssal singularity
 */
export function createTornadoVortexShellMaterial(
  element: ElementType,
  isInnerCore: boolean,
): { material: THREE.MeshBasicNodeMaterial; uFade: THREE.UniformNode<'float'> } {
  const pal = TORNADO_PALETTES[element];
  const uFade = uniform(1.0);
  const useAdditive = isInnerCore && element !== 'Dark';

  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: useAdditive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });

  const p = positionLocal;
  const yNorm = clamp(p.y, 0.0, 1.0);
  const sway = buildSCurveWhipDisplacement(yNorm, isInnerCore ? 0.52 : 0.56);
  const turb = mx_noise_float(vec3(p.x.mul(1.8), p.y.mul(5.5).sub(time.mul(5.2)), p.z.mul(1.8))).mul(0.14);
  mat.positionNode = p.add(sway).add(vec3(turb, float(0.0), turb.mul(-0.8)));

  const vUv = uv();
  const wallTex = getVfxTextureAtlas().tornadoWall;

  // Dual overlapping diagonal-spiral UV samples eliminate tile seams completely & create fierce upward shear
  const spinSpeed = isInnerCore ? 2.45 : 1.75;
  const riseSpeed = isInnerCore ? 1.95 : 1.35;
  const uvA = vec2(vUv.x.mul(2.0).add(vUv.y.mul(1.5)).sub(time.mul(spinSpeed)), vUv.y.mul(1.6).sub(time.mul(riseSpeed)));
  const uvB = vec2(vUv.x.mul(2.0).add(0.5).add(vUv.y.mul(1.1)).sub(time.mul(spinSpeed * 0.72)), vUv.y.mul(1.2).add(0.35).sub(time.mul(riseSpeed * 1.25)));

  const sA = texture(wallTex, uvA).r;
  const sB = texture(wallTex, uvB).r;
  const wisps = clamp(sA.mul(0.68).add(sB.mul(0.48)), 0.0, 1.0);

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0);
  const edgeFresnel = pow(float(1.0).sub(ndv), 2.1);
  const vertMask = smoothstep(0.0, 0.1, yNorm).mul(smoothstep(1.0, 0.84, yNorm));

  if (isInnerCore) {
    if (element === 'Dark') {
      // Pitch-black light-devouring abyssal core rimmed in electric violet-magenta plasma!
      const voidCol = mix(color('#040008'), color(pal.hotCore).mul(2.2), clamp(edgeFresnel.mul(0.85).add(wisps.mul(0.52)), 0.0, 1.0));
      mat.colorNode = voidCol;
      mat.opacityNode = clamp(smoothstep(0.08, 0.55, wisps.add(ndv.mul(0.55))).mul(vertMask).mul(uFade).mul(0.94), 0.0, 0.96);
    } else {
      const coreCol = mix(color(pal.midGlow), color(pal.hotCore), smoothstep(0.28, 0.82, wisps.add(ndv.mul(0.25))));
      mat.colorNode = coreCol.mul(2.15);
      mat.opacityNode = clamp(smoothstep(0.1, 0.62, wisps).mul(vertMask).mul(uFade).mul(0.92), 0.0, 0.95);
    }
  } else {
    // High-contrast Outer Storm Wall: dark swirling cloud/ash silhouette wrapped in glowing elemental energy streaks!
    const darkCloud = mix(color(pal.smokeDark), color(pal.smokeLit), smoothstep(0.15, 0.78, sB.add(yNorm.mul(0.22))));
    const streakMask = smoothstep(0.42, 0.88, wisps);
    const hotStreak = mix(color(pal.midGlow), color(pal.hotCore), smoothstep(0.64, 0.96, wisps)).mul(1.75);
    const rimGlow = color(pal.midGlow).mul(edgeFresnel).mul(0.68);
    mat.colorNode = mix(darkCloud, hotStreak, streakMask).add(rimGlow);
    mat.opacityNode = clamp(
      smoothstep(0.08, 0.44, wisps.add(float(0.16))).mul(vertMask).mul(float(0.62).add(edgeFresnel.mul(0.32))).mul(uFade),
      0.0,
      0.9,
    );
  }

  return { material: mat, uFade };
}

/**
 * 3D Twisted Helical Wind / Flame / Lightning Ribbon Shader (replaces rigid flat Torus rings!):
 * Uses our AI-painted `tornado_vortex_ribbon.jpg` scrolling rapidly along tapered helical ribbon strips,
 * synchronized with the exact same S-curve sway so ribbons hug the whipping funnel body!
 */
export function createTornadoRibbonMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uFade: THREE.UniformNode<'float'> } {
  const pal = TORNADO_PALETTES[element];
  const uFade = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const p = positionLocal;
  const yNorm = clamp(p.y, 0.0, 1.0);
  mat.positionNode = p.add(buildSCurveWhipDisplacement(yNorm, 0.56));

  const vUv = uv();
  const ribTex = getVfxTextureAtlas().tornadoRibbon;
  const scrollUv = vec2(vUv.x.mul(3.2).sub(time.mul(3.4)), vUv.y);
  const streak = texture(ribTex, scrollUv).r;

  const alongFade = smoothstep(0.0, 0.14, vUv.x).mul(smoothstep(1.0, 0.84, vUv.x));
  const widthFade = smoothstep(0.0, 0.25, vUv.y).mul(smoothstep(1.0, 0.75, vUv.y));
  const col = mix(color(pal.midGlow), color(pal.hotCore), smoothstep(0.45, 0.92, streak));

  mat.colorNode = col.mul(2.05);
  mat.opacityNode = clamp(smoothstep(0.1, 0.55, streak).mul(alongFade).mul(widthFade).mul(uFade).mul(0.95), 0.0, 0.96);
  return { material: mat, uFade };
}

/**
 * Ground Suction Dust Skirt & Top Mesocyclone Storm Crown Cloud Material:
 * Uses Hollywood `volumetric_smoke_puff.jpg` with glowing elemental internal illumination!
 */
export function createTornadoCloudMaterial(
  element: ElementType,
  isGroundSkirt: boolean,
): { material: THREE.MeshBasicNodeMaterial; uFade: THREE.UniformNode<'float'> } {
  const pal = TORNADO_PALETTES[element];
  const uFade = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const vUv = uv();
  const centered = vUv.sub(0.5).mul(2.0);
  const dist = length(centered);
  const puff = texture(getVfxTextureAtlas().smokePuff, vUv).r;
  const relief = smoothstep(0.14, 0.86, puff);

  const cloudCol = isGroundSkirt
    ? mix(color(pal.smokeDark), color(element === 'Fire' ? '#8f5a38' : pal.smokeLit), relief)
    : mix(color(pal.smokeDark), color(pal.smokeLit), relief);
  // Warm/electric glowing core reflection illuminating the inner/bottom cloud belly!
  const underLight = smoothstep(0.45, -0.65, centered.y).mul(smoothstep(0.95, 0.2, dist));
  const litCloud = mix(cloudCol, color(pal.cloudUnderGlow).mul(1.45), underLight.mul(isGroundSkirt ? 0.58 : 0.45));

  mat.colorNode = litCloud;
  const alpha = smoothstep(0.06, 0.44, puff).mul(smoothstep(0.98, 0.68, dist));
  mat.opacityNode = clamp(alpha.mul(uFade).mul(isGroundSkirt ? 0.86 : 0.82), 0.0, 0.9);
  return { material: mat, uFade };
}
