import * as THREE from 'three/webgpu';
import type { ElementType } from '../../types/arena';
import { getMagicSealTexture } from '../shaders/magicCircleTextures';
import {
  createReentryBowShockMaterial,
  createSolarCoronaMaterial,
  createSolarPhotosphereMaterial,
  createSolarProminenceMaterial,
  createStormCloudMaterial,
  createVolumetricBoltMaterial,
} from '../vfx/celestialShaders';
import {
  createAccretionDiskMaterial,
  createMagmaMeteorMaterial,
  createPlasmaBeamMaterial,
  createPlasmaBladeMaterial,
} from '../vfx/vfxShaders';

export interface PhotorealisticStarRig {
  group: THREE.Group;
  photosphere: THREE.Mesh;
  corona: THREE.Mesh;
  prominenceGroup: THREE.Group;
  prominences: THREE.Mesh[];
  gyroRings: THREE.Mesh[];
}

export interface FlaredPillarRig {
  group: THREE.Group;
  coreMat: THREE.MeshBasicNodeMaterial;
  sheathFade: THREE.UniformNode<'float'>;
  spirals: THREE.Mesh[];
  basePlume: THREE.Mesh;
}

export interface StormCloudRig {
  group: THREE.Group;
  uSheetFlash: THREE.UniformNode<'float'>;
  uOpacity: THREE.UniformNode<'float'>;
}

const STAR_SPHERE_GEO = new THREE.SphereGeometry(1.0, 48, 36);
const CORONA_PLANE_GEO = new THREE.PlaneGeometry(3.45, 3.45);
const GYRO_PLANE_1_GEO = new THREE.PlaneGeometry(3.35, 3.35);
const GYRO_PLANE_2_GEO = new THREE.PlaneGeometry(3.65, 3.65);
const DISK_GEO = new THREE.PlaneGeometry(4.4, 4.4);
DISK_GEO.rotateX(Math.PI / 2);
const CLOUD_PLANE_GEO = new THREE.PlaneGeometry(14, 10);

// 5 dramatic looping 3D magnetic prominence arch geometries anchored into the star sphere!
// Loops 0 & 1 sit prominently at top-left & top-right (matching the user's NASA Solar reference photo!)
// Smooth horseshoe magnetic solar prominence loops (round natural arches matching NASA Solar photo!)
interface HorseshoeSpec {
  dirAngle: number; // angle around XY rim
  tiltY: number;    // slight depth twist
  spanRad: number;  // footpoint angular separation on sphere
  height: number;   // outward arch bulge beyond sphere surface
  tubeR: number;
}

const PROMINENCE_SPECS: HorseshoeSpec[] = [
  { dirAngle: Math.PI * 0.78, tiltY: 0.14, spanRad: 0.44, height: 0.68, tubeR: 0.115 }, // Top-left iconic loop
  { dirAngle: Math.PI * 0.22, tiltY: -0.16, spanRad: 0.46, height: 0.72, tubeR: 0.12 }, // Top-right iconic loop
  { dirAngle: -Math.PI * 0.72, tiltY: 0.22, spanRad: 0.36, height: 0.42, tubeR: 0.085 }, // Lower-left loop
  { dirAngle: -Math.PI * 0.28, tiltY: -0.2, spanRad: 0.38, height: 0.44, tubeR: 0.085 }, // Lower-right loop
  { dirAngle: Math.PI * 0.5, tiltY: 0.3, spanRad: 0.34, height: 0.46, tubeR: 0.09 },    // Crown apex loop
];

const PROMINENCE_GEOS: THREE.TubeGeometry[] = PROMINENCE_SPECS.map((sp) => {
  const pts: THREE.Vector3[] = [];
  const steps = 16;
  const cx = Math.cos(sp.dirAngle);
  const sy = Math.sin(sp.dirAngle);
  const tx = -sy;
  const ty = cx;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps; // 0 -> 1 along horseshoe
    const theta = (f - 0.5) * Math.PI; // -pi/2 .. +pi/2
    const bulge = Math.cos(theta);     // 0 at footpoints, 1 at rounded apex!
    const spread = Math.sin(theta) * (sp.spanRad + bulge * 0.26); // widens outward into genuine horseshoe!
    const rOut = 0.92 + Math.pow(bulge, 0.78) * sp.height;
    const x = cx * rOut + tx * spread;
    const y = sy * rOut + ty * spread;
    const z = Math.sin(f * Math.PI) * sp.tiltY;
    pts.push(new THREE.Vector3(x, y, z));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, sp.tubeR, 8, false);
});

// Sculpted asymmetric jagged basalt asteroid geometry (never a smooth ball!)
function createJaggedAsteroidGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 3);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n1 = Math.sin(v.x * 3.1 + 0.5) * Math.cos(v.y * 2.7 - 0.8) * Math.sin(v.z * 3.4);
    const n2 = Math.cos(v.x * 6.7 - v.z * 5.2) * Math.sin(v.y * 6.1);
    const stretch = 1.0 + n1 * 0.24 + n2 * 0.1;
    v.x *= stretch * 1.12;
    v.y *= stretch * 0.86;
    v.z *= stretch * 1.24;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

const ASTEROID_GEO = createJaggedAsteroidGeometry();
// Aerodynamic bow-shock cone wrapping leading nose (nose at -Z, trailing open skirt toward +Z)
const BOW_SHOCK_GEO = new THREE.LatheGeometry(
  [
    new THREE.Vector2(0.02, -1.65),
    new THREE.Vector2(0.75, -1.32),
    new THREE.Vector2(1.22, -0.55),
    new THREE.Vector2(1.52, 0.55),
    new THREE.Vector2(1.85, 2.2),
  ],
  24,
);
BOW_SHOCK_GEO.rotateX(Math.PI / 2);

// Sculpted Lathe profile for Skill 5 Fire Pillar (flared wide at ground base & sky portal, pinched waist!)
const FLARED_PILLAR_GEO = new THREE.LatheGeometry(
  [
    new THREE.Vector2(2.6, 0),
    new THREE.Vector2(1.65, 3.5),
    new THREE.Vector2(1.05, 11),
    new THREE.Vector2(0.92, 24),
    new THREE.Vector2(1.12, 38),
    new THREE.Vector2(2.05, 48),
  ],
  24,
);

function createHelixFlameGeo(phaseOffset: number): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 36; i++) {
    const f = i / 36;
    const ang = phaseOffset + f * Math.PI * 5.2;
    const rad = (1.35 + Math.pow(1 - f, 2.2) * 1.65 + Math.pow(f, 2.6) * 0.9);
    pts.push(new THREE.Vector3(Math.cos(ang) * rad, f * 48, Math.sin(ang) * rad));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 42, 0.34, 6, false);
}

const HELIX_GEOS = [createHelixFlameGeo(0), createHelixFlameGeo((Math.PI * 2) / 3), createHelixFlameGeo((Math.PI * 4) / 3)];
const PLUME_TORUS_GEO = new THREE.TorusGeometry(2.8, 0.9, 10, 32);
PLUME_TORUS_GEO.rotateX(Math.PI / 2);

// Sculpted Cyber-Astral Broadsword Blade (sharp beveled diamond cross-section!)
const SWORD_BLADE_GEO = new THREE.ConeGeometry(0.68, 5.4, 4);
SWORD_BLADE_GEO.rotateX(Math.PI);
const SWORD_WING_GEO = new THREE.ConeGeometry(0.28, 1.9, 4);
const SWORD_RING_GEO = new THREE.PlaneGeometry(2.6, 2.6);

/**
 * Builds the 4-Layer Photorealistic Solar Sun / Raijin Supernova Core / Singularity Star Rig (Skill 7):
 * - Domain-warped photosphere with granulation, sunspots, and active flares
 * - 5 Curved 3D Solar Prominence Loops erupting from the surface
 * - Camera-billboarded Radial Solar Flare Corona Halo
 * - Rune-etched thin gyroscopic rings (Thunder) or warped accretion disk (Dark)
 */
export function buildPhotorealisticStarRig(element: ElementType, disposables: THREE.Material[]): PhotorealisticStarRig {
  const group = new THREE.Group();

  const photoB = createSolarPhotosphereMaterial(element);
  const coronaB = createSolarCoronaMaterial(element);
  const promB = createSolarProminenceMaterial(element);
  disposables.push(photoB.material, coronaB.material, promB.material);

  const photosphere = new THREE.Mesh(STAR_SPHERE_GEO, photoB.material);
  photosphere.renderOrder = 7;
  group.add(photosphere);

  const corona = new THREE.Mesh(CORONA_PLANE_GEO, coronaB.material);
  corona.renderOrder = 6;
  group.add(corona);

  const prominenceGroup = new THREE.Group();
  group.add(prominenceGroup);
  const prominences: THREE.Mesh[] = [];
  for (let i = 0; i < PROMINENCE_GEOS.length; i++) {
    const loop = new THREE.Mesh(PROMINENCE_GEOS[i], promB.material);
    loop.renderOrder = 8;
    loop.visible = i < 2; // Top-left & top-right iconic horseshoe solar prominence loops!
    prominenceGroup.add(loop);
    prominences.push(loop);
  }

  const gyroRings: THREE.Mesh[] = [];
  if (element === 'Thunder') {
    // Crisp rune-etched thin plasma gyroscope rings (NO fat plastic torus!)
    const tex = getMagicSealTexture('Thunder', 'outer');
    const runeMat = new THREE.MeshBasicNodeMaterial({
      map: tex, color: new THREE.Color('#38bdf8').multiplyScalar(2.3),
      transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    disposables.push(runeMat);
    const r1 = new THREE.Mesh(GYRO_PLANE_1_GEO, runeMat);
    const r2 = new THREE.Mesh(GYRO_PLANE_2_GEO, runeMat);
    r1.rotation.set(Math.PI * 0.34, 0.24, 0);
    r2.rotation.set(-Math.PI * 0.34, 0, Math.PI * 0.28);
    r1.renderOrder = 8;
    r2.renderOrder = 8;
    group.add(r1, r2);
    gyroRings.push(r1, r2);
  } else if (element === 'Dark') {
    const diskB = createAccretionDiskMaterial();
    disposables.push(diskB.material);
    const disk = new THREE.Mesh(DISK_GEO, diskB.material);
    disk.rotation.z = 0.25;
    disk.renderOrder = 7;
    group.add(disk);
    gyroRings.push(disk);
  }

  return { group, photosphere, corona, prominenceGroup, prominences, gyroRings };
}

/** Updates star rotation, prominence growth on charge (2 -> 5 loops), and camera-facing corona + limb prominence arches. */
export function updatePhotorealisticStarRig(
  rig: PhotorealisticStarRig,
  dt: number,
  chargeRatio: number,
  cameraPos?: THREE.Vector3,
): void {
  rig.photosphere.rotation.y += dt * (0.45 + chargeRatio * 0.55);
  rig.photosphere.rotation.z += dt * 0.12;
  if (cameraPos) {
    rig.corona.lookAt(cameraPos);
    rig.prominenceGroup.lookAt(cameraPos);
  } else {
    rig.corona.rotation.z += dt * 0.25;
  }

  const visibleLoops = Math.min(rig.prominences.length, 2 + Math.floor(chargeRatio * 3.4));
  for (let i = 0; i < rig.prominences.length; i++) {
    rig.prominences[i].visible = i < visibleLoops;
    const pulse = 0.92 + chargeRatio * 0.22 + Math.sin(performance.now() * 0.005 + i * 1.4) * 0.06;
    rig.prominences[i].scale.setScalar(pulse);
  }
  for (let r = 0; r < rig.gyroRings.length; r++) {
    rig.gyroRings[r].rotation.z += dt * (r === 0 ? 3.2 : -4.0) * (1 + chargeRatio);
  }
}

/** Builds a craggy asymmetric 3D Magma Asteroid + Atmospheric Re-Entry Bow-Shock Cone (Skill 6 Fire/Dark). */
export function buildJaggedMeteorRig(element: ElementType, disposables: THREE.Material[]): THREE.Group {
  const grp = new THREE.Group();
  const rockB = createMagmaMeteorMaterial(element);
  const shockB = createReentryBowShockMaterial(element);
  disposables.push(rockB.material, shockB.material);

  const rock = new THREE.Mesh(ASTEROID_GEO, rockB.material);
  rock.renderOrder = 7;
  const bowShock = new THREE.Mesh(BOW_SHOCK_GEO, shockB.material);
  bowShock.renderOrder = 8;
  grp.add(rock, bowShock);
  return grp;
}

/** Builds a Sculpted Cyber-Astral Plasma Greatsword + Supersonic Mach Cone (Skill 6 Thunder). */
export function buildSculptedStormSwordRig(disposables: THREE.Material[]): THREE.Group {
  const grp = new THREE.Group();
  const bladeB = createPlasmaBladeMaterial('Thunder');
  const shockB = createReentryBowShockMaterial('Thunder');
  const goldMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color('#fde047').multiplyScalar(1.9),
    transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const runeMat = new THREE.MeshBasicNodeMaterial({
    map: getMagicSealTexture('Thunder', 'inner'),
    color: new THREE.Color('#38bdf8').multiplyScalar(2.4),
    transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  disposables.push(bladeB.material, shockB.material, goldMat, runeMat);

  const blade = new THREE.Mesh(SWORD_BLADE_GEO, bladeB.material);
  blade.position.y = -2.5;
  blade.scale.set(1.15, 1.0, 0.34);
  blade.renderOrder = 7;

  const core = new THREE.Mesh(SWORD_BLADE_GEO, goldMat);
  core.position.y = -2.2;
  core.scale.set(0.36, 0.88, 0.14);
  core.renderOrder = 8;

  // Floating twin swept crossguard wings
  const wingL = new THREE.Mesh(SWORD_WING_GEO, goldMat);
  wingL.position.set(-1.05, 0.35, 0); wingL.rotation.z = 1.18; wingL.renderOrder = 7;
  const wingR = new THREE.Mesh(SWORD_WING_GEO, goldMat);
  wingR.position.set(1.05, 0.35, 0); wingR.rotation.z = -1.18; wingR.renderOrder = 7;

  const hiltRing = new THREE.Mesh(SWORD_RING_GEO, runeMat);
  hiltRing.position.y = 0.65; hiltRing.rotation.x = Math.PI / 2; hiltRing.renderOrder = 8;

  // Supersonic ionization bow-shock cone wrapping blade tip (rotated so nose points straight DOWN -Y)
  const tipShock = new THREE.Mesh(BOW_SHOCK_GEO, shockB.material);
  tipShock.rotation.x = -Math.PI / 2;
  tipShock.position.y = -3.6;
  tipShock.scale.setScalar(0.95);
  tipShock.renderOrder = 8;

  grp.add(blade, core, wingL, wingR, hiltRing, tipShock);
  return grp;
}

/** Builds a Sculpted Flared Fire/Void Pillar + 3 Helical Rising Flame Ribbons + Base Plume (Skill 5 Fire/Dark). */
export function buildFlaredFirePillarRig(element: ElementType, disposables: THREE.Material[]): FlaredPillarRig {
  const group = new THREE.Group();
  const sheath = createPlasmaBeamMaterial(element);
  const prom = createSolarProminenceMaterial(element);
  const coreHex = element === 'Fire' ? '#fffbe8' : '#fdf4ff';
  const coreMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color(coreHex).multiplyScalar(2.6),
    transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  disposables.push(sheath.material, prom.material, coreMat);

  const outerCol = new THREE.Mesh(FLARED_PILLAR_GEO, sheath.material);
  outerCol.renderOrder = 6;
  const innerCol = new THREE.Mesh(FLARED_PILLAR_GEO, coreMat);
  innerCol.scale.set(0.42, 1.0, 0.42);
  innerCol.renderOrder = 7;
  group.add(outerCol, innerCol);

  const spirals: THREE.Mesh[] = [];
  for (const hGeo of HELIX_GEOS) {
    const sm = new THREE.Mesh(hGeo, prom.material);
    sm.renderOrder = 8;
    group.add(sm);
    spirals.push(sm);
  }

  const basePlume = new THREE.Mesh(PLUME_TORUS_GEO, sheath.material);
  basePlume.position.y = 0.85;
  basePlume.renderOrder = 7;
  group.add(basePlume);

  return { group, coreMat, sheathFade: sheath.uFade, spirals, basePlume };
}

/** Builds Layered Cumulonimbus Storm Clouds with internal sheet-lightning flash (Skill 5 & 6 Thunder). */
export function buildCumulonimbusRig(disposables: THREE.Material[]): StormCloudRig {
  const group = new THREE.Group();
  const cloudB = createStormCloudMaterial();
  disposables.push(cloudB.material);

  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const rad = i === 0 ? 0 : 4.8 + (i % 2) * 2.4;
    const puff = new THREE.Mesh(CLOUD_PLANE_GEO, cloudB.material);
    puff.position.set(Math.cos(a) * rad, (i % 3) * 1.1, Math.sin(a) * rad);
    puff.rotation.x = Math.PI / 2;
    puff.rotation.z = a;
    puff.scale.setScalar(i === 0 ? 1.45 : 0.9 + (i % 3) * 0.25);
    puff.renderOrder = 5;
    group.add(puff);
  }
  return { group, uSheetFlash: cloudB.uSheetFlash, uOpacity: cloudB.uOpacity };
}

/**
 * Generates a Thick 3D Jagged Branching Volumetric Lightning Bolt Rig (main trunk + 5 forked sub-branches)
 * replacing thin 1px lines for Skill 5 Heaven's Thunder Pillars!
 */
export function buildBranchingLightningRig(
  topLocal: THREE.Vector3,
  botLocal: THREE.Vector3,
  radiusScale: number,
  disposables: THREE.Material[],
  disposableGeos: THREE.BufferGeometry[],
): { group: THREE.Group; uOpacity: THREE.UniformNode<'float'> } {
  const group = new THREE.Group();
  const boltB = createVolumetricBoltMaterial('Thunder');
  disposables.push(boltB.material);

  const pts: THREE.Vector3[] = [];
  const segs = 12;
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const p = new THREE.Vector3().lerpVectors(topLocal, botLocal, f);
    if (i > 0 && i < segs) {
      const jitter = Math.sin(f * Math.PI) * 3.8;
      p.x += (Math.random() - 0.5) * jitter;
      p.z += (Math.random() - 0.5) * jitter;
    }
    pts.push(p);
  }
  const mainGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.42 * radiusScale, 7, false);
  disposableGeos.push(mainGeo);
  const mainMesh = new THREE.Mesh(mainGeo, boltB.material);
  mainMesh.renderOrder = 8;
  group.add(mainMesh);

  // 5 jagged forked secondary branches shooting off from mid-trunk!
  for (let b = 0; b < 5; b++) {
    const startIdx = 2 + Math.floor((b / 5) * (segs - 4));
    const start = pts[startIdx].clone();
    const ang = (b / 5) * Math.PI * 2 + Math.random() * 0.9;
    const bPts: THREE.Vector3[] = [start];
    let cur = start.clone();
    for (let s = 1; s <= 4; s++) {
      cur = cur.clone().add(new THREE.Vector3(
        Math.cos(ang) * (1.8 + Math.random() * 1.6) + (Math.random() - 0.5) * 1.4,
        -(2.6 + Math.random() * 2.2),
        Math.sin(ang) * (1.8 + Math.random() * 1.6) + (Math.random() - 0.5) * 1.4,
      ));
      bPts.push(cur);
    }
    const bGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bPts), 12, 0.16 * radiusScale, 5, false);
    disposableGeos.push(bGeo);
    const bMesh = new THREE.Mesh(bGeo, boltB.material);
    bMesh.renderOrder = 8;
    group.add(bMesh);
  }

  return { group, uOpacity: boltB.uOpacity };
}
