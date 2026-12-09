import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  color,
  dot,
  float,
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
  vec3,
} from 'three/tsl';
import type { ElementType } from '../../types/arena';
import type { VfxParticleEngine } from '../vfx/VfxParticleEngine';
import { BEAM_HEX } from './combatVfxEffects';

export interface ThunderHelixRig {
  coils: THREE.Mesh[];
  fades: THREE.UniformNode<'float'>[];
}

export interface DarkBubbleOrbit {
  mesh: THREE.Mesh;
  baseFrac: number;
  speed: number;
  angleOffset: number;
  orbitMult: number;
  baseSize: number;
  phase: number;
}

export interface DarkBubbleRig {
  bubbles: DarkBubbleOrbit[];
  uFade: THREE.UniformNode<'float'>;
}

const BUBBLE_GEO = new THREE.SphereGeometry(0.65, 18, 14);

/** Builds a jagged 3D helical lightning ribbon geometry spiraling along local Y [-0.5 .. +0.5]. */
function createJaggedHelixGeometry(
  turns: number,
  baseRadius: number,
  ribbonWidth: number,
  seed: number,
): THREE.BufferGeometry {
  const segs = 72;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t - 0.5;
    const endTaper = Math.sin(t * Math.PI);
    // Sharp high-frequency zigzag lightning kinks around the helix path
    const zigR = Math.sin(i * 3.7 + seed) * 0.34 + Math.cos(i * 7.3 + seed * 1.9) * 0.22;
    const zigA = Math.sin(i * 5.1 + seed * 2.3) * 0.26;
    const ang = t * Math.PI * 2 * turns + seed + zigA;
    const rad = Math.max(0.28, baseRadius * (0.45 + 0.55 * endTaper) + zigR * endTaper);

    const cx = Math.cos(ang) * rad;
    const cz = Math.sin(ang) * rad;
    const halfW = ribbonWidth * (0.45 + 0.55 * endTaper);

    // Cross-facing normal along radial direction so ribbon reads thick from all angles
    const nx = Math.cos(ang);
    const nz = Math.sin(ang);
    const idx = i * 6;
    positions[idx] = cx - nx * halfW;
    positions[idx + 1] = y;
    positions[idx + 2] = cz - nz * halfW;
    positions[idx + 3] = cx + nx * halfW;
    positions[idx + 4] = y;
    positions[idx + 5] = cz + nz * halfW;

    if (i < segs) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Thunder Skill 3 (`Plasma Railgun`) Spiral Lightning Surround:
 * 3 jagged 3D electrical helix strands crackling rapidly around the hyper-beam (ZERO torus circles!).
 */
export function buildThunderLaserCoils(
  disposables: THREE.Material[],
  disposableGeos: THREE.BufferGeometry[],
): ThunderHelixRig {
  const specs = [
    { turns: 4.5, radius: 1.55, width: 0.22, hex: '#e0f2fe', seed: 0.4 },
    { turns: 5.5, radius: 2.05, width: 0.18, hex: '#38bdf8', seed: 2.5 },
    { turns: 3.5, radius: 2.45, width: 0.15, hex: '#fde047', seed: 4.7 },
  ];
  const coils: THREE.Mesh[] = [];
  const fades: THREE.UniformNode<'float'>[] = [];

  for (const s of specs) {
    const geo = createJaggedHelixGeometry(s.turns, s.radius, s.width, s.seed);
    const uFade = uniform(1.0);
    const mat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(s.hex).multiplyScalar(2.6),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const flicker = sin(time.mul(36.0).add(positionLocal.y.mul(18.0)).add(s.seed)).mul(0.25).add(0.85);
    mat.opacityNode = clamp(uFade.mul(flicker), 0.0, 0.98);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 8;
    coils.push(mesh);
    fades.push(uFade);
    disposables.push(mat);
    disposableGeos.push(geo);
  }
  return { coils, fades };
}

export function updateThunderLaserCoils(
  rig: ThunderHelixRig,
  dt: number,
  age: number,
  radius: number,
  dist: number,
  env: number,
): void {
  const speeds = [14.5, -18.0, 22.0];
  for (let i = 0; i < rig.coils.length; i++) {
    const c = rig.coils[i];
    c.rotation.y += dt * speeds[i];
    const jitter = 0.88 + Math.sin(age * (34 + i * 11)) * 0.16;
    c.scale.set(radius * jitter, dist, radius * jitter);
    rig.fades[i].value = env;
  }
}

/**
 * Glossy Black-Purple Void Bubble Material for Dark Skill 3 (`Abyssal Hyper-Ray`):
 * Pitch-black hollow obsidian center with boiling iridescent purple-magenta Fresnel rim (normal-blended!).
 */
function createDarkBubbleMaterial(): { material: THREE.MeshBasicNodeMaterial; uFade: THREE.UniformNode<'float'> } {
  const uFade = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
  });

  const p = positionLocal;
  const wobble = mx_noise_float(vec3(p.x.mul(3.2).add(time.mul(3.8)), p.y.mul(3.2), p.z.mul(3.2).sub(time.mul(3.1)))).mul(0.09);
  mat.positionNode = p.add(normalLocal.mul(wobble));

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0);
  const rim = pow(float(1.0).sub(ndv), 2.2);
  const swirl = mx_noise_float(vec3(p.mul(4.0).add(vec3(0.0, time.mul(2.4), 0.0)))).mul(0.5).add(0.5);

  const blackCore = color('#05010a');
  const deepPurple = color('#6b21a8');
  const brightRim = color('#e879f9').mul(1.85);

  const body = mix(blackCore, deepPurple, smoothstep(0.25, 0.72, rim.add(swirl.mul(0.22))));
  mat.colorNode = mix(body, brightRim, smoothstep(0.55, 0.95, rim));
  mat.opacityNode = clamp(smoothstep(0.0, 0.85, rim.mul(0.55).add(0.58)).mul(uFade).mul(0.92), 0.0, 0.94);
  return { material: mat, uFade };
}

/**
 * Dark Skill 3 (`Abyssal Hyper-Ray`) Void-Bubble Surround:
 * 22 pulsing black-violet abyssal bubbles swirling rapidly along the laser shaft (ZERO torus circles!).
 */
export function buildDarkLaserBubbles(
  chargeRatio: number,
  disposables: THREE.Material[],
): DarkBubbleRig {
  const count = Math.round(20 + chargeRatio * 8);
  const bMat = createDarkBubbleMaterial();
  disposables.push(bMat.material);

  const bubbles: DarkBubbleOrbit[] = [];
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(BUBBLE_GEO, bMat.material);
    mesh.renderOrder = 8;
    bubbles.push({
      mesh,
      baseFrac: i / count,
      speed: 0.75 + (i % 4) * 0.24,
      angleOffset: (i * 2.39996) % (Math.PI * 2), // golden angle spiral spacing
      orbitMult: 1.25 + (i % 5) * 0.32,
      baseSize: 0.55 + (i % 4) * 0.28,
      phase: i * 1.17,
    });
  }
  return { bubbles, uFade: bMat.uFade };
}

export function updateDarkLaserBubbles(
  rig: DarkBubbleRig,
  age: number,
  radius: number,
  dist: number,
  env: number,
): void {
  rig.uFade.value = env;
  for (let i = 0; i < rig.bubbles.length; i++) {
    const b = rig.bubbles[i];
    const frac = (b.baseFrac + age * b.speed) % 1;
    const y = -dist * 0.5 + frac * dist;
    const ang = b.angleOffset + age * (3.6 + (i % 3) * 1.1) * (i % 2 === 0 ? 1 : -1);
    const orbitR = radius * b.orbitMult * (0.72 + Math.sin(frac * Math.PI) * 0.45);
    b.mesh.position.set(Math.cos(ang) * orbitR, y, Math.sin(ang) * orbitR);

    const endFade = Math.sin(frac * Math.PI);
    const pulse = 0.82 + Math.sin(age * 8.5 + b.phase) * 0.24;
    const sc = Math.max(0.05, b.baseSize * radius * 0.65 * pulse * endFade * env);
    b.mesh.scale.setScalar(sc);
  }
}

/** Emits element-specific Skill 3 shaft VFX: Thunder crackling lightning arcs, Dark dense billowing smoke, Fire plasma whip. */
export function emitLaserShaftVfx(
  particles: VfxParticleEngine,
  element: ElementType,
  origin: THREE.Vector3,
  aimDir: THREE.Vector3,
  impact: THREE.Vector3,
  dist: number,
  radius: number,
): void {
  const [coreHex, haloHex] = BEAM_HEX[element];
  if (element === 'Thunder') {
    for (let b = 0; b < 5; b++) {
      const fracA = b < 3 ? (b / 3) * 0.7 : 0.15 + Math.random() * 0.65;
      const pA = origin.clone().addScaledVector(aimDir, dist * fracA);
      const pB = b < 3 ? origin.clone().addScaledVector(aimDir, dist * Math.min(1, fracA + 0.36)) : pA.clone();
      const amp = b < 3 ? radius * 2.8 : radius * 5.2;
      pB.add(new THREE.Vector3((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp));
      particles.emitLightningArc(pA, pB, b === 4 ? '#fde047' : b % 2 === 0 ? coreHex : haloHex, 0.18, b < 3 ? 0.24 : 0.16);
    }
  } else if (element === 'Dark') {
    for (let s = 0; s < 4; s++) {
      const pt = origin.clone().addScaledVector(aimDir, dist * (0.12 + s * 0.24 + Math.random() * 0.08));
      particles.emitBeamSmoke(pt, radius, 'Dark');
    }
  } else {
    const jitter = new THREE.Vector3((Math.random() - 0.5) * radius * 3.0, (Math.random() - 0.5) * radius * 3.0, (Math.random() - 0.5) * radius * 3.0);
    particles.emitLightningArc(origin, impact.clone().add(jitter), haloHex, 0.18, 0.16);
  }
}
