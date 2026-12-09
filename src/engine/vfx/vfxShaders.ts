import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  cameraPosition,
  clamp,
  color,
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
  sin,
  smoothstep,
  texture,
  time,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import type { ElementType } from '../../types/arena';
import { getVfxTextureAtlas } from './vfxTextureAtlas';

const ELEMENT_PALETTE: Record<
  ElementType,
  { dark: string; mid: string; hot: string; core: string }
> = {
  Fire: { dark: '#450a0a', mid: '#ea580c', hot: '#fbbf24', core: '#fffbeb' },
  Thunder: { dark: '#0c4a6e', mid: '#0284c7', hot: '#38bdf8', core: '#f0f9ff' },
  Dark: { dark: '#1e0536', mid: '#7e22ce', hot: '#d946ef', core: '#fdf4ff' },
};

/**
 * Boiling Volumetric Fire / Elemental Plasma Shader:
 * 3D simplex-noise displaces vertices into licking flames + blackbody temperature color ramp.
 */
export function createVolumetricFireMaterial(
  element: ElementType,
  displaceAmp = 0.34,
): { material: THREE.MeshBasicNodeMaterial; uOpacity: THREE.UniformNode<'float'> } {
  const pal = ELEMENT_PALETTE[element];
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const p = positionLocal;
  const n1 = mx_noise_float(vec3(p.x.mul(2.4), p.y.mul(2.4).sub(time.mul(5.8)), p.z.mul(2.4)));
  const n2 = mx_noise_float(vec3(p.x.mul(5.1).add(time.mul(3.2)), p.y.mul(5.1).sub(time.mul(8.5)), p.z.mul(5.1)));
  const turb = n1.mul(0.65).add(n2.mul(0.35));

  mat.positionNode = p.add(normalLocal.mul(turb.mul(displaceAmp)));

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0);
  const heat = clamp(ndv.mul(0.72).add(turb.mul(0.45)).add(0.28), 0.0, 1.0);

  const c1 = mix(color(pal.dark), color(pal.mid), smoothstep(0.12, 0.48, heat));
  const c2 = mix(c1, color(pal.hot), smoothstep(0.42, 0.76, heat));
  const c3 = mix(c2, color(pal.core), smoothstep(0.72, 0.96, heat));

  mat.colorNode = c3.mul(1.55);
  mat.opacityNode = clamp(smoothstep(0.08, 0.55, heat).mul(uOpacity), 0.0, 0.96);
  return { material: mat, uOpacity };
}

/**
 * Instanced Hollywood-Grade Textured Volumetric Cauliflower Smoke / Fire-Cloud Puff Shader:
 * Samples our AI-painted 3D-lit cauliflower smoke puff plate (`volumetric_smoke_puff.jpg`)
 * with crisp dark-soot outer silhouette vs glowing molten inner core for 3-layer AAA contrast!
 * Reads per-instance `aSmokeData = vec4(ageNorm, seed, emberIntensity, mode)`
 * where mode: 0=fire/ember smoke, 1=demolition dust, 2=thunder plasma mist, 3=void smoke, 4=lake spray.
 */
export function createBillowingSmokeMaterial(): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const smokeData = attribute('aSmokeData', 'vec4');
  const ageNorm = smokeData.x;
  const seed = smokeData.y;
  const ember = smokeData.z;
  const mode = smokeData.w;

  const baseUv = uv();
  const centered = baseUv.sub(0.5).mul(2.0);
  const dist = length(centered);

  // Sample AI-painted 3D cauliflower volumetric smoke plate + subtle living curl warp
  const curl = mx_noise_float(
    vec3(centered.x.mul(2.2).add(seed), centered.y.mul(2.2).sub(ageNorm.mul(1.6)), seed.mul(0.8)),
  ).mul(0.032);
  const smokeUv = clamp(baseUv.add(curl), 0.01, 0.99);
  const puffLum = texture(getVfxTextureAtlas().smokePuff, smokeUv).r;

  const cloudDensity = smoothstep(0.06, 0.42, puffLum).mul(smoothstep(0.98, 0.72, dist));
  const fadeIn = smoothstep(0.0, 0.11, ageNorm);
  const fadeOut = smoothstep(1.0, 0.28, ageNorm);

  // Hot internal fiery core rapidly cools into rich dark charcoal billowing cauliflower smoke!
  const hotMask = smoothstep(0.46, 0.02, ageNorm)
    .mul(ember)
    .mul(smoothstep(0.76, 0.12, dist))
    .mul(smoothstep(0.28, 0.85, puffLum));
  const isDust = smoothstep(0.5, 1.0, mode).mul(smoothstep(1.8, 1.2, mode));
  const isThunder = smoothstep(1.5, 2.0, mode).mul(smoothstep(2.8, 2.2, mode));
  const isVoid = smoothstep(2.5, 3.0, mode).mul(smoothstep(3.8, 3.2, mode));
  const isWater = smoothstep(3.5, 4.0, mode);

  // Baked 3D cauliflower luminance folds give crisp light-vs-shadow cloud relief!
  const relief = smoothstep(0.16, 0.86, puffLum);
  const ashDark = mix(color('#0d0c11'), color('#47434d'), relief);
  const dustCol = mix(color('#5e5446'), color('#d6cab4'), relief);
  const thunderSmoke = mix(color('#0c1e38'), color('#67c1f5'), relief);
  const voidSmoke = mix(color('#06010d'), color('#6920ab'), relief);
  const waterSpray = mix(color('#6bc6f5'), color('#f8fdff'), relief);

  let baseSmoke = mix(ashDark, dustCol, isDust);
  baseSmoke = mix(baseSmoke, thunderSmoke, isThunder);
  baseSmoke = mix(baseSmoke, voidSmoke, isVoid);
  baseSmoke = mix(baseSmoke, waterSpray, isWater);

  const emberCol = mix(
    mix(color('#ff7b14'), color('#38bdf8'), isThunder),
    color('#e04ef5'),
    isVoid,
  ).mul(2.25);

  mat.colorNode = mix(baseSmoke, emberCol, clamp(hotMask.mul(float(1.0).sub(isWater)), 0.0, 1.0));
  mat.opacityNode = clamp(cloudDensity.mul(fadeIn).mul(fadeOut).mul(0.92), 0.0, 0.94);
  return mat;
}

/** Roaring UV-scrolled turbulent Plasma Beam Shader (replaces flat cylinders). */
export function createPlasmaBeamMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uFade: THREE.UniformNode<'float'> } {
  const pal = ELEMENT_PALETTE[element];
  const uFade = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const vUv = uv();
  const scrollY = vUv.y.mul(8.0).sub(time.mul(16.0));
  const n1 = mx_noise_float(vec3(vUv.x.mul(5.0), scrollY, 1.2));
  const n2 = mx_noise_float(vec3(vUv.x.mul(10.0), scrollY.mul(1.7), 4.1));
  const streaks = clamp(n1.mul(0.6).add(n2.mul(0.4)).add(0.55), 0.0, 1.0);

  const ends = smoothstep(0.0, 0.07, vUv.y).mul(smoothstep(1.0, 0.88, vUv.y));
  const col = mix(color(pal.mid), color(pal.core), smoothstep(0.35, 0.92, streaks));

  mat.colorNode = col.mul(1.75);
  mat.opacityNode = clamp(streaks.mul(ends).mul(uFade), 0.0, 0.92);
  return { material: mat, uFade };
}

/** Swirling turbulent Storm Funnel Shader (replaces flat tornado torus rings). */
export function createTornadoFunnelMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uFade: THREE.UniformNode<'float'> } {
  const pal = ELEMENT_PALETTE[element];
  const uFade = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const vUv = uv();
  const swirlX = vUv.x.mul(6.0).add(vUv.y.mul(4.5)).sub(time.mul(6.5));
  const swirlY = vUv.y.mul(5.0).sub(time.mul(3.5));
  const band = mx_noise_float(vec3(swirlX, swirlY, 2.3)).mul(0.5).add(0.5);
  const fine = abs(mx_noise_float(vec3(swirlX.mul(2.1), swirlY.mul(2.4), 5.7)));
  const lightning = smoothstep(0.11, 0.01, fine);

  const vertFade = smoothstep(0.0, 0.14, vUv.y).mul(smoothstep(1.0, 0.72, vUv.y));
  const col = mix(color(pal.mid), color(pal.core), clamp(band.mul(0.65).add(lightning), 0.0, 1.0));

  mat.colorNode = col.mul(1.6);
  mat.opacityNode = clamp(smoothstep(0.22, 0.85, band).add(lightning.mul(0.8)).mul(vertFade).mul(uFade).mul(0.75), 0.0, 0.9);
  return { material: mat, uFade };
}

/** Gravitational-lensing swirling Spiral Accretion Disk Shader for Void Annihilation. */
export function createAccretionDiskMaterial(): {
  material: THREE.MeshBasicNodeMaterial;
  uFade: THREE.UniformNode<'float'>;
} {
  const uFade = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const ang = atan(p.y, p.x);
  const spiral = sin(ang.mul(4.0).add(r.mul(11.0)).sub(time.mul(9.5))).mul(0.5).add(0.5);
  const noise = mx_noise_float(vec3(p.x.mul(4.0), p.y.mul(4.0), time.mul(3.2))).mul(0.5).add(0.5);
  const ring = smoothstep(0.24, 0.44, r).mul(smoothstep(1.0, 0.52, r));
  const innerRim = smoothstep(0.09, 0.0, abs(r.sub(0.36)));

  const col = mix(color('#7e22ce'), color('#f5d0fe'), clamp(spiral.mul(0.65).add(innerRim), 0.0, 1.0));
  mat.colorNode = col.mul(1.75);
  mat.opacityNode = clamp(ring.mul(spiral.mul(0.55).add(noise.mul(0.45))).add(innerRim).mul(uFade), 0.0, 0.95);
  return { material: mat, uFade };
}

/** Feathered fiery/electric Crescent Energy Slash Wave shader. */
export function createSlashWaveMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uFade: THREE.UniformNode<'float'> } {
  const pal = ELEMENT_PALETTE[element];
  const uFade = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const n = mx_noise_float(vec3(p.x.mul(5.5), p.y.mul(5.5), time.mul(12.0))).mul(0.22);
  const edge = smoothstep(0.35, 0.88, r.add(n)).mul(smoothstep(1.0, 0.86, r));
  const col = mix(color(pal.mid), color(pal.core), smoothstep(0.55, 0.9, r));

  mat.colorNode = col.mul(1.75);
  mat.opacityNode = clamp(edge.mul(uFade), 0.0, 0.92);
  return { material: mat, uFade };
}

/**
 * Jagged Volcanic Rock + Glowing Molten Lava Cracks Shader for Meteor Impact & Dark Eclipse Moon.
 * Displaces geometry into craggy asteroid facets with fiery magma fissures pulsing underneath.
 */
export function createMagmaMeteorMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uOpacity: THREE.UniformNode<'float'> } {
  const pal = ELEMENT_PALETTE[element];
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: true,
  });

  const p = positionLocal;
  const rock = mx_noise_float(vec3(p.x.mul(1.9), p.y.mul(1.9), p.z.mul(1.9)));
  const fine = mx_noise_float(vec3(p.x.mul(4.5), p.y.mul(4.5), p.z.mul(4.5)));
  const crag = rock.mul(0.24).add(fine.mul(0.08));
  mat.positionNode = p.add(normalLocal.mul(crag));

  // Glowing molten magma veins running through dark charred obsidian basalt
  const crackField = abs(mx_noise_float(vec3(p.x.mul(3.2).add(time.mul(0.25)), p.y.mul(3.2), p.z.mul(3.2))));
  const vein = smoothstep(0.18, 0.015, crackField);
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const rim = smoothstep(0.55, 0.05, clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0));

  const obsidian = color(element === 'Dark' ? '#160b24' : '#241512');
  const magma = mix(color(pal.mid), color(pal.core), smoothstep(0.25, 0.9, vein)).mul(2.1);
  const heatRim = color(pal.hot).mul(rim).mul(1.35);

  mat.colorNode = mix(obsidian, magma, clamp(vein.mul(1.15), 0.0, 1.0)).add(heatRim);
  mat.opacityNode = uOpacity;
  return { material: mat, uOpacity };
}

/** Luminous Astral Plasma Blade / Spear shader with flowing energy veins for Thunder Judgment & Needle Fan. */
export function createPlasmaBladeMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uOpacity: THREE.UniformNode<'float'> } {
  const pal = ELEMENT_PALETTE[element];
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const vUv = uv();
  const pulse = mx_noise_float(vec3(vUv.x.mul(4.0), vUv.y.mul(8.0).sub(time.mul(11.0)), 1.7)).mul(0.5).add(0.5);
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0);
  const col = mix(color(pal.mid), color(pal.core), clamp(ndv.mul(0.65).add(pulse.mul(0.45)), 0.0, 1.0));

  mat.colorNode = col.mul(2.15);
  mat.opacityNode = clamp(uOpacity.mul(0.92), 0.0, 1.0);
  return { material: mat, uOpacity };
}
