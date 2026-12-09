import * as THREE from 'three/webgpu';
import type { ElementType } from '../../types/arena';
import type { SkillDefinition, SkillGrade } from '../../types/combat';
import type { MonsterEntity } from '../MonsterEntity';
import { createMagicCircleMaterial, type MagicCircleBundle } from '../shaders/magicCircleShader';
import { createPlasmaBladeMaterial, createVolumetricFireMaterial } from '../vfx/vfxShaders';
import {
  buildCumulonimbusRig,
  buildJaggedMeteorRig,
  buildPhotorealisticStarRig,
  buildSculptedStormSwordRig,
  updatePhotorealisticStarRig,
  type PhotorealisticStarRig,
  type StormCloudRig,
} from './celestialRigs';
import {
  buildDarkEclipseMoonRig,
  buildDarkSingularityRig,
  buildVoidMonolithDaggerRig,
  buildVoidStarOrbRig,
  updateDarkEclipseMoonRig,
  updateDarkSingularityRig,
  type DarkEclipseMoonRig,
  type DarkSingularityRig,
} from './darkVoidRigs';
import { buildThunderDragonRig, updateDragonCoil, type ThunderDragonRig } from './thunderDragonRig';

export interface LayeredSealNode {
  group: THREE.Group;
  outerMesh: THREE.Mesh;
  starMesh: THREE.Mesh;
  innerMesh: THREE.Mesh;
  subSeals: THREE.Mesh[];
  bundles: MagicCircleBundle[];
}

export interface ChargeVisualRig {
  root: THREE.Group;
  primarySeal: LayeredSealNode;
  secondarySeal?: LayeredSealNode;
  barrelSeals?: LayeredSealNode[];
  coreMesh?: THREE.Object3D;
  starRig?: PhotorealisticStarRig;
  dragonRig?: ThunderDragonRig;
  singularityRig?: DarkSingularityRig;
  eclipseRig?: DarkEclipseMoonRig;
  volleyNodes?: THREE.Group[];
  cataclysmActor?: THREE.Group;
  escortActors?: THREE.Group[];
  sightBeam?: THREE.Mesh;
  stormClouds?: StormCloudRig;
  disposables: THREE.Material[];
}

const SEAL_GEO = new THREE.PlaneGeometry(1, 1);
const ORB_GEO = new THREE.IcosahedronGeometry(0.9, 3);
const SPEAR_GEO = new THREE.ConeGeometry(0.18, 1.85, 6);
SPEAR_GEO.rotateX(Math.PI / 2);
const SIGHT_GEO = new THREE.CylinderGeometry(0.16, 0.16, 1, 8, 1, true);
const TMP_UP = new THREE.Vector3(0, 1, 0);
const TMP_RIGHT = new THREE.Vector3();

/** Builds a crisp 3D multi-layered counter-rotating Sacred Geometry Magic Circle rig. */
export function buildLayeredSeal(
  element: ElementType,
  grade: SkillGrade,
  disposables: THREE.Material[],
  includeSubSeals = true,
): LayeredSealNode {
  const group = new THREE.Group();
  const outerB = createMagicCircleMaterial(element, 'outer');
  const starB = createMagicCircleMaterial(element, 'star');
  const innerB = createMagicCircleMaterial(element, 'inner');
  disposables.push(outerB.material, starB.material, innerB.material);

  const outerMesh = new THREE.Mesh(SEAL_GEO, outerB.material);
  const starMesh = new THREE.Mesh(SEAL_GEO, starB.material);
  const innerMesh = new THREE.Mesh(SEAL_GEO, innerB.material);
  outerMesh.renderOrder = 6; starMesh.renderOrder = 6; innerMesh.renderOrder = 7;
  starMesh.position.z = 0.08; innerMesh.position.z = 0.16;
  group.add(outerMesh, starMesh, innerMesh);

  const bundles: MagicCircleBundle[] = [outerB, starB, innerB];
  const subSeals: THREE.Mesh[] = [];
  if (includeSubSeals && grade >= 3) {
    const count = grade === 4 ? 4 : 3;
    const subB = createMagicCircleMaterial(element, 'star');
    disposables.push(subB.material);
    bundles.push(subB);
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const m = new THREE.Mesh(SEAL_GEO, subB.material);
      m.scale.setScalar(0.32);
      m.position.set(Math.cos(ang) * 0.56, Math.sin(ang) * 0.56, 0.12);
      m.renderOrder = 7;
      group.add(m);
      subSeals.push(m);
    }
  }
  return { group, outerMesh, starMesh, innerMesh, subSeals, bundles };
}

/** Builds a Volley miniature projectile mesh: Fireball (Fire), Plasma Spear (Thunder), Obsidian Monolith Dagger (Dark). */
export function buildVolleyProjectileMesh(element: ElementType, disposables: THREE.Material[]): THREE.Group {
  if (element === 'Dark') return buildVoidMonolithDaggerRig(disposables);
  const grp = new THREE.Group();
  if (element === 'Thunder') {
    const bladeB = createPlasmaBladeMaterial(element);
    disposables.push(bladeB.material);
    const spear = new THREE.Mesh(SPEAR_GEO, bladeB.material);
    spear.scale.setScalar(1.15);
    spear.renderOrder = 7;
    grp.add(spear);
  } else {
    const fireB = createVolumetricFireMaterial(element, 0.34);
    disposables.push(fireB.material);
    const ball = new THREE.Mesh(ORB_GEO, fireB.material);
    ball.scale.setScalar(0.55);
    ball.renderOrder = 7;
    grp.add(ball);
  }
  return grp;
}

/** Constructs the complete archetype-specific 3D Charge-Up Visual Rig for any of the 7 skills. */
export function createChargeVisualRig(skill: SkillDefinition): ChargeVisualRig {
  const root = new THREE.Group();
  const disposables: THREE.Material[] = [];
  const el = skill.element;
  const primarySeal = buildLayeredSeal(el, skill.grade, disposables, true);
  root.add(primarySeal.group);

  const rig: ChargeVisualRig = { root, primarySeal, disposables };

  if (skill.delivery === 'orb') {
    if (el === 'Dark') {
      const orbRig = buildVoidStarOrbRig(disposables);
      root.add(orbRig);
      rig.coreMesh = orbRig;
    } else {
      const coreB = createVolumetricFireMaterial(el, 0.36);
      disposables.push(coreB.material);
      const coreMesh = new THREE.Mesh(ORB_GEO, coreB.material);
      coreMesh.renderOrder = 7;
      root.add(coreMesh);
      rig.coreMesh = coreMesh;
    }
  } else if (skill.delivery === 'overhead') {
    if (el === 'Thunder') {
      const dragonRig = buildThunderDragonRig(disposables);
      const stormClouds = buildCumulonimbusRig(disposables);
      root.add(dragonRig.group, stormClouds.group);
      rig.dragonRig = dragonRig;
      rig.stormClouds = stormClouds;
    } else if (el === 'Dark') {
      const singularityRig = buildDarkSingularityRig(disposables);
      root.add(singularityRig.group);
      rig.singularityRig = singularityRig;
    } else {
      const starRig = buildPhotorealisticStarRig(el, disposables);
      root.add(starRig.group);
      rig.starRig = starRig;
    }
  } else if (skill.delivery === 'volley') {
    rig.volleyNodes = [];
    for (let i = 0; i < 12; i++) {
      const node = buildVolleyProjectileMesh(el, disposables);
      node.visible = i < 3;
      root.add(node);
      rig.volleyNodes.push(node);
    }
  } else if (skill.delivery === 'laser') {
    const coreB = createVolumetricFireMaterial(el, 0.22);
    disposables.push(coreB.material);
    const coreMesh = new THREE.Mesh(ORB_GEO, coreB.material);
    coreMesh.renderOrder = 7;
    root.add(coreMesh);
    rig.coreMesh = coreMesh;

    const ringCount = el === 'Thunder' ? 4 : 3;
    rig.barrelSeals = [];
    for (let i = 0; i < ringCount; i++) {
      const seal = buildLayeredSeal(el, Math.min(2, skill.grade) as SkillGrade, disposables, false);
      root.add(seal.group);
      rig.barrelSeals.push(seal);
    }
  } else if (skill.delivery === 'pillar' || skill.delivery === 'cataclysm') {
    const secondarySeal = buildLayeredSeal(el, Math.max(2, skill.grade) as SkillGrade, disposables, true);
    root.add(secondarySeal.group);
    rig.secondarySeal = secondarySeal;

    const sightHex = el === 'Fire' ? '#fb923c' : el === 'Thunder' ? '#38bdf8' : '#d946ef';
    const sightMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(sightHex).multiplyScalar(1.9),
      transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    disposables.push(sightMat);
    const sightBeam = new THREE.Mesh(SIGHT_GEO, sightMat);
    sightBeam.renderOrder = 6;
    root.add(sightBeam);
    rig.sightBeam = sightBeam;

    if (el === 'Thunder') {
      const stormClouds = buildCumulonimbusRig(disposables);
      root.add(stormClouds.group);
      rig.stormClouds = stormClouds;
    }

    if (skill.delivery === 'cataclysm') {
      if (el === 'Thunder') {
        const sword = buildSculptedStormSwordRig(disposables);
        root.add(sword);
        rig.cataclysmActor = sword;
        rig.escortActors = [];
        for (let i = 0; i < 4; i++) {
          const esc = buildSculptedStormSwordRig(disposables);
          esc.visible = false;
          root.add(esc);
          rig.escortActors.push(esc);
        }
      } else if (el === 'Dark') {
        const eclipseRig = buildDarkEclipseMoonRig(disposables);
        root.add(eclipseRig.group);
        rig.eclipseRig = eclipseRig;
        rig.cataclysmActor = eclipseRig.group;
      } else {
        const meteor = buildJaggedMeteorRig(el, disposables);
        root.add(meteor);
        rig.cataclysmActor = meteor;
      }
    }
  }

  return rig;
}

/** Updates a 3D multi-layered seal's counter-rotation, Z-depth expansion, and shader progress. */
export function updateLayeredSeal(
  seal: LayeredSealNode,
  dt: number,
  progress: number,
  charge: number,
  scale: number,
): void {
  const spinBoost = 1 + charge * 2.6;
  seal.outerMesh.rotation.z += dt * 0.85 * spinBoost;
  seal.starMesh.rotation.z -= dt * 1.45 * spinBoost;
  seal.innerMesh.rotation.z += dt * 2.35 * spinBoost;
  seal.starMesh.position.z = 0.08 + charge * 0.14;
  seal.innerMesh.position.z = 0.16 + charge * 0.28;

  for (let i = 0; i < seal.subSeals.length; i++) {
    seal.subSeals[i].rotation.z += dt * (i % 2 === 0 ? 2.4 : -2.4) * spinBoost;
  }
  for (const b of seal.bundles) {
    b.uProgress.value = progress;
    b.uCharge.value = charge;
  }
  seal.group.scale.setScalar(scale);
}

export function disposeChargeVisualRig(rootParent: THREE.Group, rig: ChargeVisualRig): void {
  rootParent.remove(rig.root);
  for (const m of rig.disposables) m.dispose();
}

/** Positions & animates all 7 archetype-specific Charge-Up visual rigs and returns the primary spark anchor. */
export function positionChargeVisualRig(
  rig: ChargeVisualRig,
  skill: SkillDefinition,
  dt: number,
  elapsed: number,
  baseProg: number,
  chargeRatio: number,
  targetScale: number,
  caster: MonsterEntity,
  target: MonsterEntity,
  socketPos: THREE.Vector3,
  aimDir: THREE.Vector3,
  onAtmosphere?: (element: ElementType, intensity: number, holdSec: number) => void,
  cameraPos?: THREE.Vector3,
): THREE.Vector3 {
  const del = skill.delivery;
  const sealScale = targetScale * (0.4 + 0.6 * baseProg) * (1 + chargeRatio * 0.72);
  const muzzle = socketPos.clone().addScaledVector(aimDir, 2.2 + chargeRatio * 0.9);
  const tgtGround = new THREE.Vector3(target.root.position.x, 0.34, target.root.position.z);

  if (del === 'orb') {
    rig.primarySeal.group.position.copy(muzzle);
    rig.primarySeal.group.lookAt(muzzle.clone().add(aimDir));
    updateLayeredSeal(rig.primarySeal, dt, baseProg, chargeRatio, sealScale);
    if (rig.coreMesh) {
      const s = Math.min(2.6, (0.35 + chargeRatio * 1.65) * Math.min(1.45, skill.vfxScale * 0.6));
      rig.coreMesh.position.copy(muzzle).addScaledVector(aimDir, 0.35);
      rig.coreMesh.scale.setScalar(s);
      rig.coreMesh.rotation.y += dt * (4 + chargeRatio * 9);
    }
    return muzzle;
  }

  if (del === 'volley') {
    const center = caster.root.position.clone().add(new THREE.Vector3(0, caster.species.targetHeight * 0.6, 0));
    rig.primarySeal.group.position.copy(center).addScaledVector(aimDir, -0.7);
    rig.primarySeal.group.lookAt(center.clone().add(aimDir));
    updateLayeredSeal(rig.primarySeal, dt, baseProg, chargeRatio, sealScale * 1.35);

    TMP_RIGHT.crossVectors(aimDir, TMP_UP).normalize();
    if (TMP_RIGHT.lengthSq() < 0.01) TMP_RIGHT.set(1, 0, 0);
    const activeCount = Math.max(3, Math.min(12, Math.round(3 + chargeRatio * 9)));
    if (rig.volleyNodes) {
      for (let idx = 0; idx < rig.volleyNodes.length; idx++) {
        const node = rig.volleyNodes[idx];
        node.visible = idx < activeCount;
        if (!node.visible) continue;
        const frac = activeCount > 1 ? idx / (activeCount - 1) - 0.5 : 0;
        const ang = frac * Math.PI * 1.15;
        const r = 3.2 + (idx % 2) * 0.9;
        node.position.copy(center)
          .addScaledVector(TMP_RIGHT, Math.sin(ang) * r)
          .addScaledVector(TMP_UP, Math.cos(ang) * r * 0.72 + 0.8)
          .addScaledVector(aimDir, -0.5);
        node.lookAt(target.root.position);
        node.scale.setScalar(0.85 + chargeRatio * 0.45);
      }
    }
    return center;
  }

  if (del === 'laser') {
    rig.primarySeal.group.position.copy(muzzle);
    rig.primarySeal.group.lookAt(muzzle.clone().add(aimDir));
    updateLayeredSeal(rig.primarySeal, dt, baseProg, chargeRatio, sealScale);
    if (rig.coreMesh) {
      rig.coreMesh.position.copy(muzzle);
      rig.coreMesh.scale.setScalar(0.42 + chargeRatio * 0.95);
      rig.coreMesh.rotation.y += dt * 8;
    }
    if (rig.barrelSeals) {
      for (let b = 0; b < rig.barrelSeals.length; b++) {
        const d = 1.9 + (b + 1) * (2.1 + chargeRatio * 0.65);
        const bs = rig.barrelSeals[b];
        bs.group.position.copy(muzzle).addScaledVector(aimDir, d);
        bs.group.lookAt(muzzle.clone().addScaledVector(aimDir, d + 4));
        updateLayeredSeal(bs, dt * (1.2 + b * 0.35), baseProg, chargeRatio, sealScale * (0.78 - b * 0.1));
      }
    }
    return muzzle;
  }

  if (del === 'tornado') {
    rig.primarySeal.group.position.copy(tgtGround);
    rig.primarySeal.group.rotation.set(-Math.PI / 2, 0, 0);
    updateLayeredSeal(rig.primarySeal, dt, baseProg, chargeRatio, (9 + chargeRatio * 7) * (0.45 + 0.55 * baseProg));
    return tgtGround;
  }

  if (del === 'pillar' || del === 'cataclysm') {
    const skyPos = new THREE.Vector3(tgtGround.x, del === 'cataclysm' ? 54 : 48, tgtGround.z);
    if (del === 'cataclysm' && skill.element !== 'Thunder') {
      const back = caster.root.position.clone().sub(tgtGround).setY(0).normalize();
      skyPos.addScaledVector(back, 24);
    }
    rig.primarySeal.group.position.copy(skyPos);
    rig.primarySeal.group.rotation.set(Math.PI / 2, 0, 0);
    updateLayeredSeal(rig.primarySeal, dt, baseProg, chargeRatio, (13 + chargeRatio * 9) * (0.45 + 0.55 * baseProg));

    if (rig.secondarySeal) {
      rig.secondarySeal.group.position.copy(tgtGround);
      rig.secondarySeal.group.rotation.set(-Math.PI / 2, 0, 0);
      updateLayeredSeal(rig.secondarySeal, dt, baseProg, chargeRatio, (10 + chargeRatio * 8) * (0.45 + 0.55 * baseProg));
    }
    if (rig.sightBeam) {
      const diff = skyPos.clone().sub(tgtGround);
      rig.sightBeam.position.copy(tgtGround).add(skyPos).multiplyScalar(0.5);
      rig.sightBeam.scale.set(0.6 + chargeRatio * 1.4, diff.length(), 0.6 + chargeRatio * 1.4);
      rig.sightBeam.quaternion.setFromUnitVectors(TMP_UP, diff.normalize());
    }
    if (rig.stormClouds) {
      rig.stormClouds.group.position.copy(skyPos).add(new THREE.Vector3(0, 1.8, 0));
      rig.stormClouds.group.rotation.y += dt * 0.45;
      rig.stormClouds.group.scale.setScalar(1.3 + chargeRatio * 0.8);
      rig.stormClouds.uSheetFlash.value = 0.25 + Math.max(0, Math.sin(elapsed * 18) * Math.sin(elapsed * 7.3)) * (0.55 + chargeRatio * 0.8);
    }
    if (rig.cataclysmActor) {
      rig.cataclysmActor.position.copy(skyPos).add(new THREE.Vector3(0, -3.2, 0));
      const sz = (2.1 + chargeRatio * 4.2) * (0.45 + 0.55 * baseProg);
      rig.cataclysmActor.scale.setScalar(sz);
      if (rig.eclipseRig) updateDarkEclipseMoonRig(rig.eclipseRig, dt, cameraPos);
      else if (skill.element !== 'Thunder') rig.cataclysmActor.lookAt(tgtGround);
      if (rig.escortActors) {
        const escVis = Math.min(4, Math.floor(chargeRatio * 4.5));
        for (let e = 0; e < rig.escortActors.length; e++) {
          const ea = rig.escortActors[e];
          ea.visible = e < escVis;
          const ang = (e / Math.max(1, escVis)) * Math.PI * 2 + elapsed * 0.8;
          ea.position.copy(skyPos).add(new THREE.Vector3(Math.cos(ang) * 9, -2.5, Math.sin(ang) * 9));
          ea.scale.setScalar(1.75 + chargeRatio * 0.9);
        }
      }
    }
    if (del === 'cataclysm') onAtmosphere?.(skill.element, 0.55 + chargeRatio * 0.45, 3.6);
    return tgtGround;
  }

  // Skill 7 Overhead Finisher: Fire/Dark = Photorealistic Solar Sun · Thunder = Coiling Indra's Thunder Dragon!
  if (rig.dragonRig) {
    const skyHub = caster.root.position.clone()
      .add(new THREE.Vector3(0, Math.min(7.8, caster.species.targetHeight * 0.8 + 2.8) + chargeRatio * 1.4, 0))
      .addScaledVector(aimDir, 2.2);
    rig.primarySeal.group.position.copy(skyHub).add(new THREE.Vector3(0, -1.8, 0));
    rig.primarySeal.group.rotation.set(-Math.PI / 2 + 0.25, 0, 0);
    updateLayeredSeal(rig.primarySeal, dt, baseProg, chargeRatio, (8.2 + chargeRatio * 4.5) * (0.45 + 0.55 * baseProg));
    updateDragonCoil(rig.dragonRig, elapsed, skyHub, target.root.position, chargeRatio);
    if (rig.stormClouds) {
      rig.stormClouds.group.position.copy(skyHub).add(new THREE.Vector3(0, 5.2, 0));
      rig.stormClouds.group.rotation.y += dt * 0.65;
      rig.stormClouds.group.scale.setScalar(1.4 + chargeRatio * 0.8);
      rig.stormClouds.uSheetFlash.value = 0.4 + Math.max(0, Math.sin(elapsed * 22)) * (0.7 + chargeRatio * 0.9);
    }
    onAtmosphere?.('Thunder', 0.65 + chargeRatio * 0.35, 4.2);
    return rig.dragonRig.headGroup.position.clone();
  }

  const overheadPos = caster.root.position.clone()
    .add(new THREE.Vector3(0, Math.min(6.0, caster.species.targetHeight * 0.56 + 1.2) + chargeRatio * 0.35, 0))
    .addScaledVector(aimDir, 2.4);
  rig.primarySeal.group.position.copy(overheadPos).add(new THREE.Vector3(0, -1.35, 0));
  rig.primarySeal.group.rotation.set(-Math.PI / 2 + 0.32, 0, 0);
  updateLayeredSeal(rig.primarySeal, dt, baseProg, chargeRatio, (5.2 + chargeRatio * 2.8) * (0.45 + 0.55 * baseProg));
  if (rig.singularityRig) {
    const bhR = Math.min(2.35, (1.05 + chargeRatio * 1.2) * (0.55 + 0.45 * baseProg));
    rig.singularityRig.group.position.copy(overheadPos);
    rig.singularityRig.group.scale.setScalar(bhR);
    updateDarkSingularityRig(rig.singularityRig, dt, elapsed, chargeRatio, chargeRatio * 0.55, cameraPos);
  } else if (rig.starRig) {
    const sunR = Math.min(2.3, (1.05 + chargeRatio * 1.15) * (0.55 + 0.45 * baseProg));
    rig.starRig.group.position.copy(overheadPos);
    rig.starRig.group.scale.setScalar(sunR);
    updatePhotorealisticStarRig(rig.starRig, dt, chargeRatio, cameraPos);
  }
  onAtmosphere?.(skill.element, skill.element === 'Dark' ? 0.62 + chargeRatio * 0.38 : 0.45 + chargeRatio * 0.5, 4.0);
  return overheadPos;
}
