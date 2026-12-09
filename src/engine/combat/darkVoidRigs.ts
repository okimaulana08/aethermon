import * as THREE from 'three/webgpu';
import { getMagicSealTexture } from '../shaders/magicCircleTextures';
import {
  createEclipseMoonMaterial,
  createEventHorizonMaterial,
  createObsidianShardMaterial,
  createRelativisticAccretionMaterial,
  createVoidPortalRiftMaterial,
  createVoidRiftColumnMaterial,
} from '../vfx/darkVoidShaders';
import { createPlasmaBeamMaterial } from '../vfx/vfxShaders';
import { createTexturedElementalBurstMaterial } from '../vfx/vfxTextureAtlas';

export interface DarkSingularityRig {
  group: THREE.Group;
  horizon: THREE.Mesh;
  einsteinHalo: THREE.Mesh;
  accretionMain: THREE.Mesh;
  accretionTilt: THREE.Mesh;
  quasarJets: THREE.Group;
  astrolabeRings: THREE.Mesh[];
  shardRing: THREE.Group;
  shards: THREE.Mesh[];
}

export interface DarkEclipseMoonRig {
  group: THREE.Group;
  moon: THREE.Mesh;
  corona: THREE.Mesh;
  astrolabes: THREE.Mesh[];
}

export interface DarkOblivionPillarRig {
  group: THREE.Group;
  portalMesh: THREE.Mesh;
  portalFade: THREE.UniformNode<'float'>;
  voidCoreFade: THREE.UniformNode<'float'>;
  outerSheathFade: THREE.UniformNode<'float'>;
  astrolabeRings: THREE.Mesh[];
  craterDisk: THREE.Mesh;
}

const HORIZON_GEO = new THREE.SphereGeometry(1.0, 40, 32);
const EINSTEIN_GEO = new THREE.PlaneGeometry(4.2, 4.2);
const ACCRETION_GEO = new THREE.PlaneGeometry(5.6, 5.6);
ACCRETION_GEO.rotateX(Math.PI / 2);
const ASTRO_PLANE_GEO = new THREE.PlaneGeometry(3.8, 3.8);
const QUASAR_JET_GEO = new THREE.ConeGeometry(0.32, 4.6, 12, 1, true);
const SHARD_GEO = new THREE.OctahedronGeometry(0.24, 0);
SHARD_GEO.scale(0.52, 1.9, 0.32);

const DAGGER_BLADE_GEO = new THREE.ConeGeometry(0.26, 2.35, 4);
DAGGER_BLADE_GEO.rotateX(Math.PI / 2);
const DAGGER_HALO_GEO = new THREE.TorusGeometry(0.38, 0.035, 6, 20);

const ECLIPSE_MOON_GEO = new THREE.SphereGeometry(1.05, 40, 32);
const ECLIPSE_CORONA_GEO = new THREE.PlaneGeometry(4.1, 4.1);
const ECLIPSE_RING_GEO = new THREE.PlaneGeometry(3.4, 3.4);

const VOID_COLUMN_GEO = new THREE.LatheGeometry(
  [
    new THREE.Vector2(3.1, 0),
    new THREE.Vector2(1.85, 4),
    new THREE.Vector2(1.18, 15),
    new THREE.Vector2(1.08, 28),
    new THREE.Vector2(1.42, 40),
    new THREE.Vector2(2.85, 48),
  ],
  24,
);
const PORTAL_RIFT_GEO = new THREE.PlaneGeometry(18, 18);
PORTAL_RIFT_GEO.rotateX(Math.PI / 2);
const PILLAR_ASTRO_GEO = new THREE.PlaneGeometry(9.6, 9.6);
PILLAR_ASTRO_GEO.rotateX(Math.PI / 2);
const CRATER_DISK_GEO = new THREE.PlaneGeometry(12, 12);
CRATER_DISK_GEO.rotateX(-Math.PI / 2);

/** Skill 1 (`Void Star`): Pitch-black Event Horizon orb + miniature accretion ring + 2 orbiting obsidian shards. */
export function buildVoidStarOrbRig(disposables: THREE.Material[]): THREE.Group {
  const grp = new THREE.Group();
  const hB = createEventHorizonMaterial();
  const accB = createRelativisticAccretionMaterial('#d946ef');
  const shardMat = createObsidianShardMaterial();
  disposables.push(hB.material, accB.material, shardMat);

  const core = new THREE.Mesh(HORIZON_GEO, hB.material);
  core.scale.setScalar(0.72); core.renderOrder = 7;
  const disk = new THREE.Mesh(ACCRETION_GEO, accB.material);
  disk.scale.setScalar(0.55); disk.rotation.set(0.45, 0, 0.35); disk.renderOrder = 6;
  grp.add(core, disk);

  for (let i = 0; i < 2; i++) {
    const s = new THREE.Mesh(SHARD_GEO, shardMat);
    const a = i * Math.PI;
    s.position.set(Math.cos(a) * 1.18, (i === 0 ? 0.2 : -0.2), Math.sin(a) * 1.18);
    s.rotation.set(0.4, a, 0.6);
    s.renderOrder = 7;
    grp.add(s);
  }
  return grp;
}

/** Skill 2 (`Oblivion Volley`): Beveled 4-sided Obsidian-Amethyst Void Monolith Dagger + trailing violet rune halo. */
export function buildVoidMonolithDaggerRig(disposables: THREE.Material[]): THREE.Group {
  const grp = new THREE.Group();
  const shardMat = createObsidianShardMaterial();
  const edgeMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color('#e879f9').multiplyScalar(2.4),
    transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  disposables.push(shardMat, edgeMat);

  const blade = new THREE.Mesh(DAGGER_BLADE_GEO, shardMat);
  blade.renderOrder = 7;
  const aura = new THREE.Mesh(DAGGER_BLADE_GEO, edgeMat);
  aura.scale.set(1.22, 1.06, 0.82); aura.renderOrder = 6;
  const ring = new THREE.Mesh(DAGGER_HALO_GEO, edgeMat);
  ring.position.z = -0.82; ring.renderOrder = 7;
  grp.add(blade, aura, ring);
  return grp;
}

/** Skill 4 (`Abyssal Tempest`): Orbiting Obsidian Monolith Crystal Shards caught in the Dark Maelstrom. */
export function buildDarkMaelstromShards(height: number, width: number, disposables: THREE.Material[]): THREE.Mesh[] {
  const shardMat = createObsidianShardMaterial();
  disposables.push(shardMat);
  const shards: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(SHARD_GEO, shardMat);
    const ang = (i / 6) * Math.PI * 2;
    const hFrac = 0.14 + (i / 6) * 0.72;
    const rad = (2.1 + hFrac * 3.4) * width;
    m.position.set(Math.cos(ang) * rad, hFrac * height, Math.sin(ang) * rad);
    m.scale.setScalar(2.2 + (i % 3) * 0.65);
    m.rotation.set(0.45, ang, 0.35);
    m.renderOrder = 7;
    shards.push(m);
  }
  return shards;
}

/** Skill 5 (`Pillar of Oblivion`): Sky Dimensional Rift Portal + Inverted Black-Core Void Beam + 5 Astrolabe Rings. */
export function buildDarkOblivionPillarRig(disposables: THREE.Material[]): DarkOblivionPillarRig {
  const group = new THREE.Group();
  const portalB = createVoidPortalRiftMaterial();
  const voidColB = createVoidRiftColumnMaterial();
  const outerSheath = createPlasmaBeamMaterial('Dark');
  const astroMat = new THREE.MeshBasicNodeMaterial({
    map: getMagicSealTexture('Dark', 'outer'),
    color: new THREE.Color('#e879f9').multiplyScalar(2.2),
    transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  disposables.push(portalB.material, voidColB.material, outerSheath.material, astroMat);

  const portalMesh = new THREE.Mesh(PORTAL_RIFT_GEO, portalB.material);
  portalMesh.position.y = 48.2; portalMesh.renderOrder = 6;
  const innerBlack = new THREE.Mesh(VOID_COLUMN_GEO, voidColB.material);
  innerBlack.scale.set(0.66, 1, 0.66); innerBlack.renderOrder = 7;
  const outerViolet = new THREE.Mesh(VOID_COLUMN_GEO, outerSheath.material);
  outerViolet.renderOrder = 6;

  const craterDisk = new THREE.Mesh(CRATER_DISK_GEO, portalB.material);
  craterDisk.position.y = 0.42; craterDisk.renderOrder = 6;

  group.add(portalMesh, innerBlack, outerViolet, craterDisk);

  const astrolabeRings: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const r = new THREE.Mesh(PILLAR_ASTRO_GEO, astroMat);
    r.position.y = 4 + i * 10;
    r.scale.setScalar(0.75 + (i % 2) * 0.32);
    r.renderOrder = 8;
    group.add(r);
    astrolabeRings.push(r);
  }

  return {
    group, portalMesh, portalFade: portalB.uFade,
    voidCoreFade: voidColB.uFade, outerSheathFade: outerSheath.uFade,
    astrolabeRings, craterDisk,
  };
}

/** Skill 6 (`Cataclysm Eclipse`): Cracked Obsidian Eclipse Moon + Diamond-Ring Corona + Dual Astrolabe Rings. */
export function buildDarkEclipseMoonRig(disposables: THREE.Material[]): DarkEclipseMoonRig {
  const group = new THREE.Group();
  const moonB = createEclipseMoonMaterial();
  // Showcase AI-painted Abyssal Void Vortex plate (`dark_void_vortex.jpg`) framing the Eclipse Moon!
  const coronaB = createTexturedElementalBurstMaterial('Dark', 0, -1.8);
  const ringMat = new THREE.MeshBasicNodeMaterial({
    map: getMagicSealTexture('Dark', 'outer'),
    color: new THREE.Color('#f5d0fe').multiplyScalar(2.1),
    transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  disposables.push(moonB.material, coronaB.material, ringMat);

  const moon = new THREE.Mesh(ECLIPSE_MOON_GEO, moonB.material);
  moon.renderOrder = 7;
  const corona = new THREE.Mesh(ECLIPSE_CORONA_GEO, coronaB.material);
  corona.scale.setScalar(1.32);
  corona.renderOrder = 6;

  const r1 = new THREE.Mesh(ECLIPSE_RING_GEO, ringMat);
  const r2 = new THREE.Mesh(ECLIPSE_RING_GEO, ringMat);
  r1.rotation.set(Math.PI * 0.36, 0.25, 0);
  r2.rotation.set(-Math.PI * 0.36, 0, Math.PI * 0.25);
  r1.renderOrder = 8; r2.renderOrder = 8;

  group.add(moon, corona, r1, r2);
  return { group, moon, corona, astrolabes: [r1, r2] };
}

export function updateDarkEclipseMoonRig(rig: DarkEclipseMoonRig, dt: number, cameraPos?: THREE.Vector3): void {
  rig.moon.rotation.y += dt * 0.9;
  rig.moon.rotation.x += dt * 0.35;
  if (cameraPos) rig.corona.lookAt(cameraPos);
  else rig.corona.rotation.z += dt * 0.4;
  rig.astrolabes[0].rotation.z += dt * 2.2;
  rig.astrolabes[1].rotation.z -= dt * 2.8;
}

/**
 * Skill 7 (`Eternal Singularity`): 6-Layer Interstellar Gargantua Black Hole Rig:
 * Pitch-black Event Horizon + Gravitationally-Lensed Einstein Halo + Dual Relativistic Accretion Disks
 * + Twin Polar Quasar Jets + Interlocking Astrolabe Rings + 8 Orbiting Obsidian Shards!
 */
export function buildDarkSingularityRig(disposables: THREE.Material[]): DarkSingularityRig {
  const group = new THREE.Group();
  const horizonB = createEventHorizonMaterial();
  // Showcase AI-painted Abyssal Void Vortex (`dark_void_vortex.jpg`) as the Black Hole's spinning lensing halo!
  const einsteinB = createTexturedElementalBurstMaterial('Dark', 0, -2.6);
  const accMainB = createRelativisticAccretionMaterial('#d946ef');
  const accTiltB = createRelativisticAccretionMaterial('#7e22ce');
  const jetMat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color('#f5d0fe').multiplyScalar(2.6),
    transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const astroMat = new THREE.MeshBasicNodeMaterial({
    map: getMagicSealTexture('Dark', 'star'),
    color: new THREE.Color('#c084fc').multiplyScalar(2.0),
    transparent: true, opacity: 0.76, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const shardMat = createObsidianShardMaterial();
  disposables.push(horizonB.material, einsteinB.material, accMainB.material, accTiltB.material, jetMat, astroMat, shardMat);

  const horizon = new THREE.Mesh(HORIZON_GEO, horizonB.material);
  horizon.renderOrder = 8;
  const einsteinHalo = new THREE.Mesh(EINSTEIN_GEO, einsteinB.material);
  einsteinHalo.scale.setScalar(1.38);
  einsteinHalo.renderOrder = 7;

  const accretionMain = new THREE.Mesh(ACCRETION_GEO, accMainB.material);
  accretionMain.rotation.set(0.22, 0, 0.28); accretionMain.renderOrder = 7;
  const accretionTilt = new THREE.Mesh(ACCRETION_GEO, accTiltB.material);
  accretionTilt.scale.setScalar(0.82); accretionTilt.rotation.set(-0.32, 0.5, -0.22); accretionTilt.renderOrder = 6;

  // Twin Polar Relativistic Quasar Jets shooting from North & South poles!
  const quasarJets = new THREE.Group();
  const jetTop = new THREE.Mesh(QUASAR_JET_GEO, jetMat);
  jetTop.position.y = 2.6; jetTop.renderOrder = 7;
  const jetBot = new THREE.Mesh(QUASAR_JET_GEO, jetMat);
  jetBot.position.y = -2.6; jetBot.rotation.x = Math.PI; jetBot.renderOrder = 7;
  quasarJets.add(jetTop, jetBot);
  quasarJets.rotation.z = 0.28;

  const astro1 = new THREE.Mesh(ASTRO_PLANE_GEO, astroMat);
  const astro2 = new THREE.Mesh(ASTRO_PLANE_GEO, astroMat);
  astro1.rotation.set(Math.PI * 0.35, 0.2, 0);
  astro2.rotation.set(-Math.PI * 0.38, 0.4, 0.3);
  astro1.renderOrder = 8; astro2.renderOrder = 8;

  const shardRing = new THREE.Group();
  const shards: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const sm = new THREE.Mesh(SHARD_GEO, shardMat);
    sm.scale.setScalar(0.95 + (i % 3) * 0.35);
    sm.renderOrder = 8;
    shardRing.add(sm);
    shards.push(sm);
  }

  group.add(horizon, einsteinHalo, accretionMain, accretionTilt, quasarJets, astro1, astro2, shardRing);
  return {
    group, horizon, einsteinHalo, accretionMain, accretionTilt, quasarJets,
    astrolabeRings: [astro1, astro2], shardRing, shards,
  };
}

/** Animates the Gargantua Black Hole's relativistic accretion spin, lensed halo, polar jets, and inward-spiraling shards. */
export function updateDarkSingularityRig(
  rig: DarkSingularityRig,
  dt: number,
  elapsed: number,
  chargeRatio: number,
  vortexFactor: number,
  cameraPos?: THREE.Vector3,
): void {
  const speed = 1 + chargeRatio * 1.4 + vortexFactor * 2.4;
  rig.accretionMain.rotation.y += dt * 3.8 * speed;
  rig.accretionTilt.rotation.y -= dt * 2.6 * speed;
  rig.quasarJets.rotation.y += dt * 4.2 * speed;
  const jetLen = 0.72 + chargeRatio * 0.55 + vortexFactor * 0.75;
  rig.quasarJets.scale.set(0.85 + vortexFactor * 0.35, jetLen, 0.85 + vortexFactor * 0.35);

  if (cameraPos) rig.einsteinHalo.lookAt(cameraPos);
  else rig.einsteinHalo.rotation.z += dt * 0.5;

  rig.astrolabeRings[0].rotation.z += dt * 2.8 * speed;
  rig.astrolabeRings[1].rotation.z -= dt * 3.5 * speed;

  // Orbiting obsidian shards spiral closer & faster into the Event Horizon during active Vortex Pull!
  const pullIn = 1.0 - vortexFactor * 0.36;
  for (let i = 0; i < rig.shards.length; i++) {
    const a = (i / rig.shards.length) * Math.PI * 2 + elapsed * (2.6 + (i % 3) * 0.5) * speed;
    const rad = (2.15 + (i % 2) * 0.55) * pullIn;
    rig.shards[i].position.set(Math.cos(a) * rad, Math.sin(a * 2 + i) * 0.48 * pullIn, Math.sin(a) * rad);
    rig.shards[i].rotation.set(a, a * 1.3, 0.5);
  }
}
