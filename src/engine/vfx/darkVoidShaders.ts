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

/**
 * Absolute Pitch-Black Event Horizon Sphere with razor-sharp blazing Fresnel Photon Ring.
 * Uses NormalBlending + depthWrite so the center truly swallows all light behind it!
 */
export function createEventHorizonMaterial(): {
  material: THREE.MeshBasicNodeMaterial;
  uOpacity: THREE.UniformNode<'float'>;
} {
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: true,
  });

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0);
  // Crisp silhouette-hugging photon ring — interior stays pure pitch-black void!
  const outerRim = pow(float(1.0).sub(ndv), 3.6);
  const razorRim = pow(float(1.0).sub(ndv), 8.5);
  const swirl = mx_noise_float(positionLocal.mul(4.2).add(vec3(time.mul(1.8), time.mul(-1.2), 0.7))).mul(0.5).add(0.5);

  const voidBlack = vec3(0.008, 0.0, 0.02);
  const violetGlow = mix(color('#7e22ce'), color('#e879f9'), swirl).mul(outerRim).mul(2.1);
  const photonWhite = color('#fdf4ff').mul(razorRim).mul(3.4);

  mat.colorNode = voidBlack.add(violetGlow).add(photonWhite);
  mat.opacityNode = uOpacity;
  return { material: mat, uOpacity };
}

/**
 * Interstellar Gargantua Relativistic Swirling Accretion Disk Shader:
 * Blinding lavender-white inner photon orbit, turbulent multi-arm violet/magenta plasma lanes,
 * and glowing crimson-amethyst outer relativistic dust halo.
 */
export function createRelativisticAccretionMaterial(
  tintHex = '#c084fc',
): { material: THREE.MeshBasicNodeMaterial; uFade: THREE.UniformNode<'float'> } {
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

  const spiralA = sin(ang.mul(3.0).add(r.mul(13.5)).sub(time.mul(8.8))).mul(0.5).add(0.5);
  const spiralB = sin(ang.mul(6.0).add(r.mul(22.0)).sub(time.mul(14.5))).mul(0.5).add(0.5);
  const turb = mx_noise_float(vec3(cos(ang).mul(3.5), sin(ang).mul(3.5), r.mul(5.2).sub(time.mul(3.2)))).mul(0.5).add(0.5);

  const diskMask = smoothstep(0.24, 0.34, r).mul(smoothstep(1.0, 0.44, r));
  const innerPhotonRing = smoothstep(0.065, 0.0, abs(r.sub(0.32)));
  const lanes = clamp(spiralA.mul(0.55).add(spiralB.mul(0.25)).add(turb.mul(0.45)), 0.0, 1.0);

  const outerCol = color('#581c87');
  const midCol = color(tintHex);
  const hotCol = color('#f43f5e');
  const whiteHot = color('#fdf4ff');

  const c1 = mix(outerCol, midCol, smoothstep(0.25, 0.78, lanes));
  const c2 = mix(c1, hotCol, smoothstep(0.65, 0.94, spiralB).mul(0.5));
  const c3 = mix(c2, whiteHot, clamp(innerPhotonRing.mul(1.25).add(smoothstep(0.84, 1.0, lanes).mul(0.45)), 0.0, 1.0));

  mat.colorNode = c3.mul(2.15);
  mat.opacityNode = clamp(diskMask.mul(lanes.mul(0.75).add(0.22)).add(innerPhotonRing.mul(1.1)).mul(uFade), 0.0, 0.96);
  return { material: mat, uFade };
}

/**
 * Camera-Aligned Gravitationally-Lensed Einstein Halo & Cosmic Starburst Corona:
 * Creates the iconic Gargantua upper & lower lensed light-bending ring around the Black Hole!
 */
export function createEinsteinHaloMaterial(): {
  material: THREE.MeshBasicNodeMaterial;
  uOpacity: THREE.UniformNode<'float'>;
} {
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

  // Tight luminous Einstein ring hugging r ~ 0.48 + slightly warped vertical top/bottom gravitational lobes
  const einsteinRing = smoothstep(0.11, 0.0, abs(r.sub(0.48)));
  const outerMist = smoothstep(0.98, 0.42, r).mul(smoothstep(0.34, 0.48, r));
  const shimmer = mx_noise_float(vec3(cos(ang).mul(4.2), sin(ang).mul(4.2), time.mul(2.2))).mul(0.5).add(0.5);
  // Subtle horizontal relativistic lens streak across the black-hole equator
  const eqStreak = smoothstep(0.16, 0.0, abs(p.y)).mul(smoothstep(1.0, 0.36, abs(p.x)));

  const ringCol = mix(color('#9333ea'), color('#f5d0fe'), clamp(einsteinRing.mul(0.85).add(shimmer.mul(0.35)), 0.0, 1.0));
  const mistCol = mix(color('#4c1d95'), color('#ec4899'), shimmer);
  const finalCol = mistCol.mul(outerMist).mul(0.95).add(ringCol.mul(einsteinRing).mul(2.35)).add(color('#e879f9').mul(eqStreak).mul(1.35));

  mat.colorNode = finalCol;
  mat.opacityNode = clamp(einsteinRing.mul(0.95).add(outerMist.mul(0.58)).add(eqStreak.mul(0.65)).mul(uOpacity), 0.0, 0.96);
  return { material: mat, uOpacity };
}

/**
 * Total Solar Eclipse Obsidian Moon Shader (Skill 6 Cataclysm Eclipse):
 * Smooth pitch-black obsidian moon sphere fractured with glowing crimson-violet dimensional fissures
 * and an intense total-eclipse diamond-ring rim (100% distinct from Fire's jagged basalt meteor!).
 */
export function createEclipseMoonMaterial(): {
  material: THREE.MeshBasicNodeMaterial;
  uOpacity: THREE.UniformNode<'float'>;
} {
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: true,
  });

  const p = positionLocal;
  const crack1 = abs(mx_noise_float(p.mul(3.4).add(vec3(time.mul(0.22), 0.0, 0.0))));
  const crack2 = abs(mx_noise_float(p.mul(6.8).sub(vec3(0.0, time.mul(0.35), 1.7))));
  const rift = clamp(smoothstep(0.11, 0.01, crack1).add(smoothstep(0.08, 0.01, crack2).mul(0.65)), 0.0, 1.0);
  const crater = mx_noise_float(p.mul(5.2)).mul(0.5).add(0.5);

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0);
  const eclipseRim = pow(float(1.0).sub(ndv), 3.4);

  const darkRock = mix(color('#05010a'), color('#1b0b2e'), crater.mul(0.65));
  const riftGlow = mix(color('#a855f7'), color('#f43f5e'), smoothstep(0.35, 0.95, rift)).mul(2.4);
  const diamondRim = mix(color('#d946ef'), color('#fdf4ff'), pow(float(1.0).sub(ndv), 6.0)).mul(eclipseRim).mul(2.8);

  mat.colorNode = mix(darkRock, riftGlow, rift).add(diamondRim);
  mat.opacityNode = uOpacity;
  return { material: mat, uOpacity };
}

/**
 * Inverted Antimatter Void Column / Beam Shader (Skill 3 Laser, Skill 4 Funnel Core, Skill 5 Pillar):
 * Pitch-black light-erasing core framed by blazing electric-magenta & violet dimensional tear borders!
 */
export function createVoidRiftColumnMaterial(): {
  material: THREE.MeshBasicNodeMaterial;
  uFade: THREE.UniformNode<'float'>;
} {
  const uFade = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const vUv = uv();
  const scroll = vUv.y.mul(7.0).add(time.mul(13.5));
  const n1 = mx_noise_float(vec3(vUv.x.mul(5.5), scroll, 1.3)).mul(0.5).add(0.5);
  const n2 = abs(mx_noise_float(vec3(vUv.x.mul(11.0), scroll.mul(1.6), 4.7)));
  const crack = smoothstep(0.14, 0.015, n2);

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0);
  // Center facing viewer is dark antimatter void; silhouette edges blaze with violet/magenta energy!
  const edgeGlow = pow(float(1.0).sub(ndv), 1.9);
  const ends = smoothstep(0.0, 0.08, vUv.y).mul(smoothstep(1.0, 0.86, vUv.y));

  const coreVoid = color('#06010f');
  const edgeCol = mix(color('#9333ea'), color('#f5d0fe'), clamp(edgeGlow.mul(0.8).add(crack), 0.0, 1.0)).mul(2.35);
  const riftHighlight = color('#f43f5e').mul(crack).mul(1.8);

  mat.colorNode = mix(coreVoid, edgeCol, clamp(edgeGlow.mul(1.15).add(n1.mul(0.22)), 0.0, 1.0)).add(riftHighlight);
  mat.opacityNode = clamp(ends.mul(float(0.72).add(edgeGlow.mul(0.28))).mul(uFade), 0.0, 0.94);
  return { material: mat, uFade };
}

/** Pitch-Black Cracked Dimensional Sky-Tear Portal Shader (Skill 5 Pillar of Oblivion). */
export function createVoidPortalRiftMaterial(): {
  material: THREE.MeshBasicNodeMaterial;
  uFade: THREE.UniformNode<'float'>;
} {
  const uFade = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const ang = atan(p.y, p.x);
  const jag = mx_noise_float(vec3(cos(ang).mul(4.5), sin(ang).mul(4.5), time.mul(1.9))).mul(0.18);
  const rad = r.add(jag);

  const inside = smoothstep(0.88, 0.56, rad);
  const rim = smoothstep(0.16, 0.0, abs(rad.sub(0.68)));
  const swirl = sin(ang.mul(5.0).sub(r.mul(10.0)).add(time.mul(6.0))).mul(0.5).add(0.5);

  const abyss = color('#030008');
  const rimCol = mix(color('#a855f7'), color('#f5d0fe'), swirl).mul(2.4);
  mat.colorNode = mix(abyss, rimCol, clamp(rim.mul(1.3), 0.0, 1.0));
  mat.opacityNode = clamp(inside.add(rim).mul(uFade), 0.0, 0.96);
  return { material: mat, uFade };
}

/** Dark Glossy Obsidian Crystal + Glowing Violet Rune Vein Shader for Void Shards & Monolith Daggers. */
export function createObsidianShardMaterial(): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: true,
  });
  const p = positionLocal;
  const vein = smoothstep(0.18, 0.02, abs(mx_noise_float(p.mul(5.2).add(vec3(0.0, time.mul(3.5), 0.0)))));
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const rim = pow(float(1.0).sub(clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0)), 2.2);

  const obsidian = color('#110620');
  const glow = mix(color('#9333ea'), color('#f5d0fe'), rim).mul(2.2);
  mat.colorNode = mix(obsidian, glow, clamp(vein.mul(0.85).add(rim.mul(0.75)), 0.0, 1.0));
  return mat;
}
