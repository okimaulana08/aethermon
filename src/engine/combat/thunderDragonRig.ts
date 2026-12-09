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
  normalWorld,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  smoothstep,
  time,
  vec3,
} from 'three/tsl';

export interface ThunderDragonRig {
  group: THREE.Group;
  headGroup: THREE.Group;
  lowerJaw: THREE.Mesh;
  segments: THREE.Mesh[];
}

const SEG_COUNT = 34;

// Sculpted continuous dragon body cylinder-segment (overlapping elongated tapered vertebrae = zero pearl gaps!)
const BODY_SEG_GEO = new THREE.CylinderGeometry(0.76, 0.92, 1.85, 10, 1, false);
BODY_SEG_GEO.rotateX(Math.PI / 2);

const SNOUT_GEO = new THREE.ConeGeometry(1.05, 3.6, 5);
SNOUT_GEO.rotateX(Math.PI / 2);
const BROW_GEO = new THREE.BoxGeometry(1.75, 0.42, 1.45);
const JAW_GEO = new THREE.ConeGeometry(0.72, 2.55, 4);
JAW_GEO.rotateX(Math.PI / 2);
const EYE_GEO = new THREE.SphereGeometry(0.28, 10, 8);
const FIN_GEO = new THREE.ConeGeometry(0.22, 1.75, 4);
const MANE_GEO = new THREE.ConeGeometry(0.24, 2.2, 4);

function buildAntlerGeo(side: 1 | -1): THREE.TubeGeometry {
  const pts = [
    new THREE.Vector3(side * 0.55, 0.65, -0.35),
    new THREE.Vector3(side * 1.35, 1.55, -1.45),
    new THREE.Vector3(side * 2.05, 2.35, -3.0),
    new THREE.Vector3(side * 1.75, 3.05, -4.4),
  ];
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.16, 6, false);
}

function buildWhiskerGeo(side: 1 | -1): THREE.TubeGeometry {
  const pts = [
    new THREE.Vector3(side * 0.58, -0.05, 1.05),
    new THREE.Vector3(side * 1.65, -0.4, 0.25),
    new THREE.Vector3(side * 2.45, 0.25, -1.3),
    new THREE.Vector3(side * 3.1, -0.35, -2.9),
  ];
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.085, 5, false);
}

const ANTLER_L_GEO = buildAntlerGeo(-1);
const ANTLER_R_GEO = buildAntlerGeo(1);
const WHISKER_L_GEO = buildWhiskerGeo(-1);
const WHISKER_R_GEO = buildWhiskerGeo(1);

/**
 * Rich Deep-Sapphire & Crackling Electric-Cyan Dragon Scale Shader (NormalBlending):
 * Keeps the dragon's sculptural 3D silhouette crisp against bright storm bloom while electric veins & Fresnel rim blaze!
 */
function createDragonScaleMaterial(): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    opacity: 0.94,
    depthWrite: true,
    side: THREE.DoubleSide,
  });

  const p = positionLocal;
  const vein = abs(mx_noise_float(vec3(p.x.mul(3.8), p.y.mul(3.8).sub(time.mul(6.5)), p.z.mul(3.8))));
  const crackle = smoothstep(0.16, 0.02, vein);
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(abs(dot(normalWorld, viewDir)), 0.0, 1.0);
  const rim = pow(float(1.0).sub(ndv), 2.1);

  const deepIndigo = color('#071d4d');
  const electricBlue = color('#0284c7');
  const brightCyan = color('#7dd3fc');
  const whiteCore = color('#f0f9ff');

  const base = mix(deepIndigo, electricBlue, smoothstep(0.15, 0.85, ndv));
  const withRim = mix(base, brightCyan.mul(1.55), clamp(rim.mul(1.2), 0.0, 1.0));
  mat.colorNode = withRim.add(whiteCore.mul(crackle).mul(1.75));
  return mat;
}

/**
 * Builds Skill 7 Thunder Sovereign — Indra's Thunder Dragon (Kirin / Raijin Colossal Eastern Lightning Dragon):
 * - Sculpted ferocious 3D draconic head with armored brow, sweeping golden lightning antlers, blazing eyes & snapping jaw
 * - 34 tightly-overlapping sinuous sapphire-cyan scale segments forming ONE unbroken coiling serpentine dragon body!
 */
export function buildThunderDragonRig(disposables: THREE.Material[]): ThunderDragonRig {
  const group = new THREE.Group();
  const scaleMat = createDragonScaleMaterial();
  const goldHornMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color('#facc15').multiplyScalar(1.65),
  });
  const finMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color('#38bdf8').multiplyScalar(1.95),
    transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const eyeMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color('#fef08a').multiplyScalar(2.6),
  });
  disposables.push(scaleMat, goldHornMat, finMat, eyeMat);

  // 1. Ferocious Sculpted Eastern Lightning Dragon Head
  const headGroup = new THREE.Group();
  const skull = new THREE.Mesh(SNOUT_GEO, scaleMat);
  skull.position.set(0, 0.25, 0.55);
  skull.scale.set(1.18, 0.95, 1.0);
  skull.renderOrder = 8;

  const brow = new THREE.Mesh(BROW_GEO, scaleMat);
  brow.position.set(0, 0.68, -0.15);
  brow.rotation.x = 0.22;
  brow.renderOrder = 8;

  const lowerJaw = new THREE.Mesh(JAW_GEO, scaleMat);
  lowerJaw.position.set(0, -0.4, 0.45);
  lowerJaw.rotation.x = 0.34;
  lowerJaw.renderOrder = 8;

  const eyeL = new THREE.Mesh(EYE_GEO, eyeMat); eyeL.position.set(-0.62, 0.48, 0.45); eyeL.renderOrder = 9;
  const eyeR = new THREE.Mesh(EYE_GEO, eyeMat); eyeR.position.set(0.62, 0.48, 0.45); eyeR.renderOrder = 9;

  const hornL = new THREE.Mesh(ANTLER_L_GEO, goldHornMat); hornL.renderOrder = 8;
  const hornR = new THREE.Mesh(ANTLER_R_GEO, goldHornMat); hornR.renderOrder = 8;
  const whiskL = new THREE.Mesh(WHISKER_L_GEO, finMat); whiskL.renderOrder = 8;
  const whiskR = new THREE.Mesh(WHISKER_R_GEO, finMat); whiskR.renderOrder = 8;
  headGroup.add(skull, brow, lowerJaw, eyeL, eyeR, hornL, hornR, whiskL, whiskR);

  for (let m = 0; m < 8; m++) {
    const ang = (m / 8) * Math.PI * 2;
    const spike = new THREE.Mesh(MANE_GEO, m % 2 === 0 ? finMat : goldHornMat);
    spike.position.set(Math.cos(ang) * 0.96, Math.sin(ang) * 0.92, -1.05);
    spike.rotation.set(-Math.PI * 0.36, 0, ang - Math.PI / 2);
    spike.renderOrder = 8;
    headGroup.add(spike);
  }
  group.add(headGroup);

  // 2. 34 Tightly-Overlapping Sinuous Serpentine Segments (Unbroken Dragon Body!) + Jagged Lightning Dorsal Ridge
  const segments: THREE.Mesh[] = [];
  for (let i = 0; i < SEG_COUNT; i++) {
    const f = i / (SEG_COUNT - 1);
    const taper = Math.max(0.18, (1 - Math.pow(f, 1.45)) * 1.05);
    const seg = new THREE.Mesh(BODY_SEG_GEO, scaleMat);
    seg.scale.set(taper, taper, 1.0);
    seg.renderOrder = 7;

    if (i % 2 === 0) {
      const fin = new THREE.Mesh(FIN_GEO, i % 4 === 0 ? goldHornMat : finMat);
      fin.position.set(0, 0.85, 0);
      fin.rotation.x = -0.58;
      fin.scale.setScalar(Math.max(0.32, taper * 1.15));
      fin.renderOrder = 8;
      seg.add(fin);
    }
    group.add(seg);
    segments.push(seg);
  }

  return { group, headGroup, lowerJaw, segments };
}

/**
 * Coils Indra's Thunder Dragon in an unbroken majestic storm helix above the caster during Hold-to-Charge!
 */
export function updateDragonCoil(
  rig: ThunderDragonRig,
  elapsed: number,
  centerPos: THREE.Vector3,
  targetPos: THREE.Vector3,
  chargeRatio: number,
): void {
  const scaleMult = 0.78 + chargeRatio * 0.52;
  const coilRad = 4.2 + chargeRatio * 1.6;
  const headAng = elapsed * (2.2 + chargeRatio * 1.1);

  const headPos = new THREE.Vector3(
    centerPos.x + Math.cos(headAng) * coilRad,
    centerPos.y + 1.8 + Math.sin(elapsed * 3.2) * 0.65,
    centerPos.z + Math.sin(headAng) * coilRad,
  );
  rig.headGroup.position.copy(headPos);
  rig.headGroup.scale.setScalar(scaleMult * 1.38);
  rig.headGroup.lookAt(targetPos);
  rig.lowerJaw.rotation.x = 0.24 + chargeRatio * 0.36 + Math.sin(elapsed * 14) * 0.08;

  const prevPos = headPos.clone();
  for (let i = 0; i < rig.segments.length; i++) {
    const f = (i + 1) / rig.segments.length;
    const ang = headAng - f * Math.PI * (2.35 + chargeRatio * 0.55);
    const r = coilRad * (1 + f * 0.14);
    const segPos = new THREE.Vector3(
      centerPos.x + Math.cos(ang) * r,
      centerPos.y + 1.8 - f * (3.6 + chargeRatio * 1.4) + Math.sin(elapsed * 5.5 - f * 8) * 0.55,
      centerPos.z + Math.sin(ang) * r,
    );
    const seg = rig.segments[i];
    const dist = Math.max(0.5, segPos.distanceTo(prevPos));
    const taper = Math.max(0.18, (1 - Math.pow(f, 1.45)) * scaleMult);
    // Position at midpoint between adjacent spine points & stretch Z so body is 100% seamless unbroken tube!
    seg.position.copy(segPos).add(prevPos).multiplyScalar(0.5);
    seg.scale.set(taper * 0.92, taper * 0.92, (dist / 1.85) * 1.32);
    seg.lookAt(prevPos);
    prevPos.copy(segPos);
  }
}

/**
 * Updates Indra's Thunder Dragon during its ferocious seamless S-curve Serpentine Dive Attack!
 */
export function updateDragonDive(
  rig: ThunderDragonRig,
  headPos: THREE.Vector3,
  forwardDir: THREE.Vector3,
  elapsed: number,
  chargeRatio: number,
): void {
  const scaleMult = 0.92 + chargeRatio * 0.55;
  rig.headGroup.position.copy(headPos);
  rig.headGroup.scale.setScalar(scaleMult * 1.42);
  rig.headGroup.lookAt(headPos.clone().add(forwardDir));
  rig.lowerJaw.rotation.x = 0.52 + Math.sin(elapsed * 18) * 0.1;

  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(forwardDir, up);
  if (right.lengthSq() < 0.01) right.set(1, 0, 0);
  else right.normalize();
  const orthoUp = new THREE.Vector3().crossVectors(right, forwardDir).normalize();

  const prevPos = headPos.clone();
  for (let i = 0; i < rig.segments.length; i++) {
    const f = (i + 1) / rig.segments.length;
    const distBack = (i + 1) * (0.88 + chargeRatio * 0.28);
    const wave = Math.sin(elapsed * 14 - i * 0.45) * (1.7 + chargeRatio * 0.9) * Math.min(1, f * 2.5);
    const waveY = Math.cos(elapsed * 11 - i * 0.4) * (1.0 + chargeRatio * 0.5) * Math.min(1, f * 2.5);

    const segPos = headPos.clone()
      .addScaledVector(forwardDir, -distBack)
      .addScaledVector(right, wave)
      .addScaledVector(orthoUp, waveY);

    const seg = rig.segments[i];
    const dist = Math.max(0.5, segPos.distanceTo(prevPos));
    const taper = Math.max(0.2, (1 - Math.pow(f, 1.42)) * scaleMult);
    seg.position.copy(segPos).add(prevPos).multiplyScalar(0.5);
    seg.scale.set(taper * 0.95, taper * 0.95, (dist / 1.85) * 1.38);
    seg.lookAt(prevPos);
    prevPos.copy(segPos);
  }
}
