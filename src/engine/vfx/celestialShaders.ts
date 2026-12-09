import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  float,
  length,
  mix,
  mx_noise_float,
  normalLocal,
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
  vec3,
} from 'three/tsl';
import type { ElementType } from '../../types/arena';

/**
 * NASA-Inspired Photorealistic Solar Photosphere / Storm Star Shader (WebGPU TSL):
 * - 3-stage 3D Domain-Warped FBM creates dense churning plasma granulation cells & swirls
 * - Deep dark magnetic sunspots preserve high-contrast surface detail without bloom washout
 * - Localized HDR Active Flare Hotspots & Fresnel chromosphere rim glow fiercely
 */
export function createSolarPhotosphereMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uOpacity: THREE.UniformNode<'float'> } {
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: true,
  });

  const p = positionLocal;
  const pScaled = p.mul(2.9);
  const tSlow = time.mul(0.24);

  // Domain warping for authentic convective plasma swirl filaments
  const wX = mx_noise_float(vec3(pScaled.x.add(tSlow), pScaled.y.sub(tSlow.mul(0.6)), pScaled.z));
  const wY = mx_noise_float(vec3(pScaled.x.add(4.7), pScaled.y.add(tSlow.mul(0.8)), pScaled.z.sub(3.1)));
  const wZ = mx_noise_float(vec3(pScaled.x.sub(2.9), pScaled.y.add(6.3), pScaled.z.add(tSlow.mul(0.7))));
  const warp = vec3(wX, wY, wZ);

  const warpedP = pScaled.add(warp.mul(1.45));
  const oct1 = mx_noise_float(warpedP.mul(1.65));
  const oct2 = mx_noise_float(warpedP.mul(4.1).add(vec3(0.0, time.mul(0.55), 0.0)));
  const oct3 = mx_noise_float(warpedP.mul(8.8).sub(vec3(time.mul(0.4), 0.0, 0.0)));
  const gran = clamp(oct1.mul(0.52).add(oct2.mul(0.32)).add(oct3.mul(0.16)).mul(0.5).add(0.52), 0.0, 1.0);

  // Subtle organic boiling relief (keeps spherical star profile crisp, never lumpy!)
  mat.positionNode = p.add(normalLocal.mul(oct1.mul(0.028).add(oct2.mul(0.014))));

  // Deep dark magnetic sunspots & blazing localized white-gold active flare regions
  const spotField = mx_noise_float(p.mul(2.35).add(warp.mul(0.7)));
  const sunspot = smoothstep(-0.18, -0.54, spotField);
  const flareField = mx_noise_float(warpedP.mul(2.2).add(vec3(2.5, time.mul(0.35), -1.7)));
  const activeFlare = pow(clamp(flareField.mul(0.5).add(0.5), 0.0, 1.0), 4.2).mul(2.6);

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0);
  const rim = pow(float(1.0).sub(ndv), 2.8);

  if (element === 'Fire') {
    const umbra = color('#060000');
    const deepRed = color('#4f0700');
    const moltenOrange = color('#d93b00');
    const goldGran = color('#ff9d14');
    const flareWhite = color('#fffbe0');

    const c1 = mix(deepRed, moltenOrange, smoothstep(0.16, 0.56, gran));
    const c2 = mix(c1, goldGran, smoothstep(0.56, 0.88, gran));
    const withSpots = mix(c2, umbra, sunspot.mul(0.96));
    const body = withSpots.mul(0.96);
    const chromosphere = color('#ff3800').mul(rim).mul(1.75);
    const flares = flareWhite.mul(clamp(activeFlare, 0.0, 1.35)).mul(1.38);
    mat.colorNode = body.add(chromosphere).add(flares);
  } else if (element === 'Thunder') {
    const umbra = color('#020718');
    const deepCobalt = color('#082f6e');
    const arcCyan = color('#0ea5e9');
    const brightPlasma = color('#7dd3fc');
    const flareWhite = color('#f0f9ff');

    const c1 = mix(deepCobalt, arcCyan, smoothstep(0.2, 0.58, gran));
    const c2 = mix(c1, brightPlasma, smoothstep(0.55, 0.88, gran));
    const withSpots = mix(c2, umbra, sunspot.mul(0.88));
    const chromosphere = color('#38bdf8').mul(rim).mul(2.15);
    const flares = flareWhite.mul(clamp(activeFlare, 0.0, 1.5)).mul(1.55);
    mat.colorNode = withSpots.mul(1.05).add(chromosphere).add(flares);
  } else {
    // Dark Singularity: pitch-black event horizon with glowing warped violet photon rim
    const horizon = color('#040008');
    const rimCol = mix(color('#7e22ce'), color('#f5d0fe'), smoothstep(0.3, 0.9, gran));
    const darkCore = mix(horizon, rimCol.mul(2.3), clamp(rim, 0.0, 1.0));
    mat.colorNode = darkCore.add(color('#e879f9').mul(activeFlare.mul(0.35)));
  }

  mat.opacityNode = uOpacity;
  return { material: mat, uOpacity };
}

/**
 * Streaming Fibrous Solar Prominence / Magnetic Plasma Loop Shader (for curved 3D TubeGeometry arches):
 * Renders blazing crimson-orange plasma filaments erupting out of the sun's surface and arcing back in.
 */
export function createSolarProminenceMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uOpacity: THREE.UniformNode<'float'> } {
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: element === 'Fire' ? THREE.NormalBlending : THREE.AdditiveBlending,
  });

  const vUv = uv();
  // uv.x runs 0 -> 1 along magnetic horseshoe arch; uv.y wraps around filament strand
  const flowA = mx_noise_float(vec3(vUv.x.mul(6.0).sub(time.mul(1.35)), vUv.y.mul(10.0), 1.4));
  const flowB = mx_noise_float(vec3(vUv.x.mul(13.0).add(time.mul(2.0)), vUv.y.mul(16.0), 4.7));
  const strands = clamp(flowA.mul(0.6).add(flowB.mul(0.4)).mul(0.5).add(0.5), 0.0, 1.0);

  const archEnv = smoothstep(0.0, 0.07, vUv.x).mul(smoothstep(1.0, 0.93, vUv.x));
  const footHeat = pow(abs(vUv.x.sub(0.5)).mul(2.0), 2.4);
  // Crisp wispy plasma strands (carves gaps through the arch so it never looks like a solid pipe!)
  const wispMask = smoothstep(0.32, 0.78, strands).mul(archEnv);

  const outerHex = element === 'Fire' ? '#7a0a00' : element === 'Thunder' ? '#0284c7' : '#7e22ce';
  const midHex = element === 'Fire' ? '#eb3b00' : element === 'Thunder' ? '#38bdf8' : '#d946ef';
  const hotHex = element === 'Fire' ? '#ffcf48' : element === 'Thunder' ? '#f0f9ff' : '#fdf4ff';

  const col1 = mix(color(outerHex), color(midHex), smoothstep(0.28, 0.7, strands));
  const col2 = mix(col1, color(hotHex), clamp(footHeat.mul(0.8).add(smoothstep(0.76, 0.96, strands).mul(0.45)), 0.0, 1.0));

  mat.colorNode = col2.mul(element === 'Fire' ? 1.38 : 1.95);
  mat.opacityNode = clamp(wispMask.mul(0.92).mul(uOpacity), 0.0, 0.94);
  return { material: mat, uOpacity };
}

/**
 * Billboarded Radial Solar Flare Rays & Soft Chromospheric Corona Halo behind Skill 7 Star.
 */
export function createSolarCoronaMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uOpacity: THREE.UniformNode<'float'> } {
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const ang = atan(p.y, p.x);
  const cA = cos(ang);
  const sA = sin(ang);

  const rays1 = mx_noise_float(vec3(cA.mul(3.4), sA.mul(3.4), r.mul(1.6).sub(time.mul(0.65)))).mul(0.5).add(0.5);
  const rays2 = mx_noise_float(vec3(cA.mul(8.5), sA.mul(8.5), r.mul(2.2).sub(time.mul(1.05)))).mul(0.5).add(0.5);
  const flareStr = pow(clamp(rays1.mul(0.65).add(rays2.mul(0.35)), 0.0, 1.0), 1.6);

  // Peaks just outside the photosphere limb (r ~ 0.44), feathers softly out to r = 1.0
  const innerHalo = smoothstep(0.95, 0.36, r);
  const rayReach = smoothstep(1.0, 0.38, r).mul(flareStr);
  const intensity = clamp(pow(innerHalo, 2.2).mul(0.78).add(rayReach.mul(0.85)), 0.0, 1.0);

  const outerHex = element === 'Fire' ? '#dc2600' : element === 'Thunder' ? '#0284c7' : '#7e22ce';
  const innerHex = element === 'Fire' ? '#ffcf5c' : element === 'Thunder' ? '#bae6fd' : '#f5d0fe';
  const col = mix(color(outerHex), color(innerHex), smoothstep(0.75, 0.38, r));

  mat.colorNode = col.mul(1.65);
  mat.opacityNode = clamp(intensity.mul(uOpacity), 0.0, 0.92);
  return { material: mat, uOpacity };
}

/**
 * Aerodynamic Atmospheric Re-Entry Bow-Shock Plasma Cone Shader for Skill 6 Meteor & Storm Sword.
 */
export function createReentryBowShockMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uOpacity: THREE.UniformNode<'float'> } {
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const vUv = uv();
  // uv.y = 0 at leading shock nose, 1 at trailing plasma wake
  const streak1 = mx_noise_float(vec3(vUv.x.mul(7.0), vUv.y.mul(4.5).sub(time.mul(14.0)), 1.2)).mul(0.5).add(0.5);
  const streak2 = mx_noise_float(vec3(vUv.x.mul(15.0), vUv.y.mul(8.0).sub(time.mul(22.0)), 3.9)).mul(0.5).add(0.5);
  const plasma = clamp(streak1.mul(0.62).add(streak2.mul(0.38)), 0.0, 1.0);

  const noseBright = smoothstep(0.65, 0.0, vUv.y);
  const tailFade = smoothstep(1.0, 0.22, vUv.y);
  const alpha = clamp(noseBright.mul(0.85).add(plasma.mul(tailFade).mul(0.85)), 0.0, 1.0).mul(smoothstep(0.0, 0.05, vUv.y));

  const tailHex = element === 'Fire' ? '#dc2600' : element === 'Thunder' ? '#0284c7' : '#7e22ce';
  const noseHex = element === 'Fire' ? '#fff7d6' : element === 'Thunder' ? '#f0f9ff' : '#fdf4ff';
  const col = mix(color(tailHex), color(noseHex), clamp(noseBright.mul(0.85).add(plasma.mul(0.3)), 0.0, 1.0));

  mat.colorNode = col.mul(2.1);
  mat.opacityNode = clamp(alpha.mul(0.9).mul(uOpacity), 0.0, 0.95);
  return { material: mat, uOpacity };
}

/**
 * Volumetric Billowing Storm Cumulonimbus Cloud Shader with live internal sheet-lightning flash!
 */
export function createStormCloudMaterial(): {
  material: THREE.MeshBasicNodeMaterial;
  uSheetFlash: THREE.UniformNode<'float'>;
  uOpacity: THREE.UniformNode<'float'>;
} {
  const uSheetFlash = uniform(0.0);
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const p = uv().sub(0.5).mul(2.0);
  const d = length(p);
  const n1 = mx_noise_float(vec3(p.x.mul(2.6).add(time.mul(0.35)), p.y.mul(2.6), 2.1));
  const n2 = mx_noise_float(vec3(p.x.mul(5.4).sub(time.mul(0.45)), p.y.mul(5.4), 5.3));
  const fbm = n1.mul(0.65).add(n2.mul(0.35));

  const cloudMask = smoothstep(0.96, 0.22, d.add(fbm.mul(0.38)));
  const shade = smoothstep(-0.5, 0.65, p.y.add(fbm.mul(0.3)));
  const darkStorm = mix(color('#080f24'), color('#253a63'), shade);
  const innerLit = color('#7dd3fc').mul(uSheetFlash).mul(smoothstep(0.75, 0.05, d).mul(1.85));

  mat.colorNode = darkStorm.add(innerLit);
  mat.opacityNode = clamp(cloudMask.mul(0.88).mul(uOpacity), 0.0, 0.92);
  return { material: mat, uSheetFlash, uOpacity };
}

/**
 * Thick 3D Volumetric Branching Lightning Tube Shader (white blinding core + electric cyan/violet Fresnel edge).
 */
export function createVolumetricBoltMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uOpacity: THREE.UniformNode<'float'> } {
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0);
  const flicker = mx_noise_float(vec3(uv().x.mul(18.0), time.mul(38.0), 1.1)).mul(0.25).add(0.9);
  const edgeHex = element === 'Thunder' ? '#38bdf8' : element === 'Dark' ? '#c084fc' : '#fb923c';
  const col = mix(color(edgeHex), color('#ffffff'), smoothstep(0.25, 0.72, ndv));

  mat.colorNode = col.mul(2.55).mul(flicker);
  mat.opacityNode = clamp(uOpacity, 0.0, 1.0);
  return { material: mat, uOpacity };
}
