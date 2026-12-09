import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  clamp,
  float,
  length,
  max,
  mix,
  mx_noise_float,
  smoothstep,
  texture,
  time,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import type { ElementType } from '../../types/arena';
import { getMagicSealTexture, type MagicSealLayer } from './magicCircleTextures';

const ELEMENT_CIRCLE_COLORS: Record<ElementType, [string, string]> = {
  Fire: ['#ff5a1f', '#fde047'],
  Thunder: ['#0ea5e9', '#e0f2fe'],
  Dark: ['#9333ea', '#f5d0fe'],
};

export interface MagicCircleBundle {
  material: THREE.MeshBasicNodeMaterial;
  uProgress: THREE.UniformNode<'float'>;
  uCharge: THREE.UniformNode<'float'>;
  uPrimaryColor: THREE.UniformNode<'color'>;
  uSecondaryColor: THREE.UniformNode<'color'>;
}

/**
 * AAA Multi-Layered Sacred Geometry Magic Circle Shader (WebGPU TSL):
 * Combines 1024x1024 crisp high-DPI procedural sacred rune/star masks with live TSL
 * plasma shimmer, radial charge-lock progress gauge, and blinding HDR overcharge surge.
 */
export function createMagicCircleMaterial(
  initialElement: ElementType = 'Fire',
  layer: MagicSealLayer = 'star',
): MagicCircleBundle {
  const [primHex, secHex] = ELEMENT_CIRCLE_COLORS[initialElement];
  const uProgress = uniform(0.0);
  const uCharge = uniform(0.0);
  const uPrimaryColor = uniform(new THREE.Color(primHex));
  const uSecondaryColor = uniform(new THREE.Color(secHex));

  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const tex = getMagicSealTexture(initialElement, layer);
  const vUv = uv();
  const centered = vUv.sub(0.5).mul(2.0);
  const r = length(centered);
  const angle = atan(centered.y, centered.x);

  // Sample razor-sharp sacred geometry mask (alpha channel encodes glow + crisp strokes)
  const maskSample = texture(tex, vUv);
  const maskVal = max(maskSample.r, maskSample.a);

  // Live animated plasma shimmer coursing across the sacred lines
  const shimmer = mx_noise_float(vec3(centered.x.mul(5.5), centered.y.mul(5.5), time.mul(4.2)))
    .mul(0.28)
    .add(0.86);

  // Live circumferential charge gauge ring on the outer rim (fills smoothly 0 -> 100% during hold)
  const angNorm = angle.add(Math.PI).div(Math.PI * 2);
  const gaugeArc = smoothstep(0.025, 0.005, abs(r.sub(0.955)))
    .mul(smoothstep(angNorm.sub(0.02), angNorm, uCharge.add(0.04)))
    .mul(uCharge.mul(0.85));

  // Subtle focused energy aperture glow inside inner layer
  const coreGlow = layer === 'inner'
    ? smoothstep(0.32, 0.0, r).mul(uProgress.mul(0.55).add(uCharge.mul(0.65)))
    : float(0.0);

  const combinedMask = clamp(max(maskVal.mul(shimmer), max(gaugeArc, coreGlow)), 0.0, 1.0);
  const outerClip = smoothstep(1.0, 0.96, r);

  // Two-tone sacred gradient: deep elemental outer -> hot luminous inner -> white-hot at 100% overcharge
  const hotMix = clamp(float(1.0).sub(r.mul(0.75)).add(uCharge.mul(0.45)), 0.0, 1.0);
  const baseCol = mix(uPrimaryColor, uSecondaryColor, hotMix);
  const overchargeWhite = vec3(1.0, 0.98, 0.95).mul(smoothstep(0.82, 1.0, uCharge).mul(0.9));
  const hdrBoost = float(1.45).add(uProgress.mul(0.65)).add(uCharge.mul(1.25));

  mat.colorNode = baseCol.mul(hdrBoost).add(overchargeWhite);
  mat.opacityNode = clamp(combinedMask.mul(outerClip).mul(smoothstep(0.0, 0.14, uProgress)), 0.0, 1.0);

  return { material: mat, uProgress, uCharge, uPrimaryColor, uSecondaryColor };
}

export function applyMagicCircleElement(bundle: MagicCircleBundle, element: ElementType): void {
  const [prim, sec] = ELEMENT_CIRCLE_COLORS[element];
  bundle.uPrimaryColor.value.set(prim);
  bundle.uSecondaryColor.value.set(sec);
}
