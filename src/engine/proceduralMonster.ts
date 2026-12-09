import * as THREE from 'three/webgpu';
import type { BoneSocketName, MonsterSpecies } from '../types/monster';
import {
  createMonsterOutlineMaterial,
  createMonsterToonMaterial,
  type MonsterDissolveUniforms,
} from './shaders/monsterShaders';

export interface ProceduralRigParts {
  bodyRoot: THREE.Group;
  headPivot: THREE.Group;
  leftWings: THREE.Group[];
  rightWings: THREE.Group[];
  rightArmPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  tailPivot: THREE.Group;
  haloRing: THREE.Mesh | null;
}

export interface ProceduralMonsterBuild {
  root: THREE.Group;
  sockets: Record<BoneSocketName, THREE.Object3D>;
  parts: ProceduralRigParts;
  disposables: Array<{ dispose: () => void }>;
}

function addOutlinedMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  outlineMat: THREE.Material,
  pos: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
  withOutline = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(...pos);
  mesh.rotation.set(...rot);
  mesh.scale.set(...scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);

  if (withOutline) {
    const out = new THREE.Mesh(geo, outlineMat);
    out.position.set(...pos);
    out.rotation.set(...rot);
    out.scale.set(...scale);
    parent.add(out);
  }
  return mesh;
}

/**
 * Blueprint Section 0 Rule 4:
 * Procedural Articulated Winged Cyber-Monster Mesh (torso, head, glowing eyes, tail,
 * flapping wings, weapon/claw, and named bone sockets) styled with TSL Cel-Shader + Outline.
 */
export function buildProceduralMonster(
  species: MonsterSpecies,
  dissolveUniforms: MonsterDissolveUniforms,
): ProceduralMonsterBuild {
  const root = new THREE.Group();
  root.name = `Procedural_${species.id}`;
  const bodyRoot = new THREE.Group();
  root.add(bodyRoot);

  const disposables: Array<{ dispose: () => void }> = [];
  const p = species.palette;

  const primaryMat = createMonsterToonMaterial({
    colorHex: p.primary,
    rimHex: p.rim,
    rimStrength: 0.95,
    sharedUniforms: dissolveUniforms,
  });
  const secondaryMat = createMonsterToonMaterial({
    colorHex: p.secondary,
    rimHex: p.rim,
    rimStrength: 0.72,
    sharedUniforms: dissolveUniforms,
  });
  const accentMat = createMonsterToonMaterial({
    colorHex: p.accent,
    rimHex: p.rim,
    emissiveHex: p.accent,
    emissiveIntensity: 1.5,
    sharedUniforms: dissolveUniforms,
  });
  const eyeMat = createMonsterToonMaterial({
    colorHex: p.eye,
    rimHex: p.eye,
    emissiveHex: p.eye,
    emissiveIntensity: 2.2,
    sharedUniforms: dissolveUniforms,
  });
  const wingMat = createMonsterToonMaterial({
    colorHex: p.wing,
    rimHex: p.accent,
    emissiveHex: p.wing,
    emissiveIntensity: 0.9,
    sharedUniforms: dissolveUniforms,
  });
  const outlineMat = createMonsterOutlineMaterial(dissolveUniforms, 0.022);
  disposables.push(primaryMat, secondaryMat, accentMat, eyeMat, wingMat, outlineMat);

  // Shared unit geometries (all tracked for clean disposal)
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const octGeo = new THREE.OctahedronGeometry(0.55, 1);
  const coneGeo = new THREE.ConeGeometry(0.45, 1.3, 5);
  const cylGeo = new THREE.CylinderGeometry(0.32, 0.42, 1.0, 7);
  const wingBladeGeo = new THREE.ConeGeometry(0.52, 2.2, 4);
  wingBladeGeo.rotateZ(Math.PI / 2);
  wingBladeGeo.scale(1.0, 0.14, 0.72);
  disposables.push(boxGeo, octGeo, coneGeo, cylGeo, wingBladeGeo);

  const headPivot = new THREE.Group();
  const rightArmPivot = new THREE.Group();
  const leftArmPivot = new THREE.Group();
  const tailPivot = new THREE.Group();
  const leftWings: THREE.Group[] = [];
  const rightWings: THREE.Group[] = [];
  let haloRing: THREE.Mesh | null = null;

  const isSeed = species.stage === 'Seed';
  const isQuad = Boolean(species.isQuadruped);

  if (isSeed) {
    // Seed stage: compact glowing elemental core creature with horn/antennas & energy wing-wisps
    const coreGeo = species.attribute === 'Glitch' ? boxGeo : octGeo;
    addOutlinedMesh(bodyRoot, coreGeo, primaryMat, outlineMat, [0, 0, 0], [0, 0, 0], [1.1, 1.0, 1.1]);
    addOutlinedMesh(bodyRoot, coneGeo, accentMat, outlineMat, [0, 0.72, 0.12], [0.2, 0, 0], [0.45, 0.6, 0.45]);
    headPivot.position.set(0, 0.12, 0.45);
    addOutlinedMesh(headPivot, boxGeo, eyeMat, outlineMat, [-0.22, 0.06, 0.14], [0, 0, 0], [0.16, 0.12, 0.1], false);
    addOutlinedMesh(headPivot, boxGeo, eyeMat, outlineMat, [0.22, 0.06, 0.14], [0, 0, 0], [0.16, 0.12, 0.1], false);
    bodyRoot.add(headPivot);
  } else {
    // Articulated Torso + Chest Core
    const torsoScale: [number, number, number] = isQuad ? [1.05, 0.82, 1.65] : [0.95, 1.15, 0.78];
    addOutlinedMesh(bodyRoot, octGeo, primaryMat, outlineMat, [0, 0, 0], [0, 0, 0], torsoScale);
    addOutlinedMesh(bodyRoot, boxGeo, secondaryMat, outlineMat, [0, 0.12, 0.12], [0, 0, 0], [0.76, 0.56, 0.56]);
    addOutlinedMesh(bodyRoot, octGeo, accentMat, outlineMat, [0, 0.15, 0.46], [0, 0, 0], [0.34, 0.34, 0.24], false);

    // Sculpted Head + Crest Horn + Glowing Eyes
    headPivot.position.set(0, isQuad ? 0.42 : 0.92, isQuad ? 0.85 : 0.16);
    addOutlinedMesh(headPivot, octGeo, primaryMat, outlineMat, [0, 0.15, 0.08], [0, 0, 0], [0.76, 0.68, 0.85]);
    addOutlinedMesh(headPivot, coneGeo, secondaryMat, outlineMat, [0, 0.1, 0.46], [Math.PI / 2, 0, 0], [0.5, 0.5, 0.42]);
    // Dual cyber horns / ear fins
    addOutlinedMesh(headPivot, coneGeo, accentMat, outlineMat, [-0.28, 0.52, -0.05], [-0.25, 0, 0.38], [0.24, 0.68, 0.24]);
    addOutlinedMesh(headPivot, coneGeo, accentMat, outlineMat, [0.28, 0.52, -0.05], [-0.25, 0, -0.38], [0.24, 0.68, 0.24]);
    // Glowing anime visor eyes
    addOutlinedMesh(headPivot, boxGeo, eyeMat, outlineMat, [-0.2, 0.16, 0.42], [0, -0.18, 0.12], [0.18, 0.09, 0.08], false);
    addOutlinedMesh(headPivot, boxGeo, eyeMat, outlineMat, [0.2, 0.16, 0.42], [0, 0.18, -0.12], [0.18, 0.09, 0.08], false);
    bodyRoot.add(headPivot);

    // Arms & Plasma Blade / Cyber Gauntlets
    leftArmPivot.position.set(-0.68, 0.32, 0.06);
    addOutlinedMesh(leftArmPivot, cylGeo, secondaryMat, outlineMat, [-0.15, -0.35, 0.14], [0.35, 0, 0.28], [0.46, 0.78, 0.46]);
    bodyRoot.add(leftArmPivot);

    rightArmPivot.position.set(0.68, 0.32, 0.06);
    addOutlinedMesh(rightArmPivot, cylGeo, secondaryMat, outlineMat, [0.15, -0.35, 0.14], [0.35, 0, -0.28], [0.46, 0.78, 0.46]);
    if (species.stage === 'Champion' || species.stage === 'Ultimate' || species.stage === 'Sovereign') {
      addOutlinedMesh(rightArmPivot, coneGeo, accentMat, outlineMat, [0.24, -0.58, 0.82], [Math.PI / 2, 0, 0], [0.24, 1.35, 0.12], false);
    }
    bodyRoot.add(rightArmPivot);

    // Armored Legs
    const legZ = isQuad ? 0.52 : 0.0;
    addOutlinedMesh(bodyRoot, cylGeo, secondaryMat, outlineMat, [-0.36, -0.78, legZ], [-0.18, 0, 0.08], [0.56, 0.85, 0.56]);
    addOutlinedMesh(bodyRoot, cylGeo, secondaryMat, outlineMat, [0.36, -0.78, legZ], [-0.18, 0, -0.08], [0.56, 0.85, 0.56]);
    if (isQuad) {
      addOutlinedMesh(bodyRoot, cylGeo, secondaryMat, outlineMat, [-0.38, -0.78, -0.56], [0.18, 0, 0.08], [0.58, 0.85, 0.58]);
      addOutlinedMesh(bodyRoot, cylGeo, secondaryMat, outlineMat, [0.38, -0.78, -0.56], [0.18, 0, -0.08], [0.58, 0.85, 0.58]);
    }
  }

  // Articulated Wings (1 pair for Seed-Ultimate, 2 pairs for Sovereign/Fusion)
  const wingSpanScale = isSeed ? 0.55 : species.stage === 'Sovereign' ? 1.45 : species.stage === 'Ultimate' ? 1.25 : 0.95;
  for (let pair = 0; pair < species.wingPairs; pair++) {
    const yOff = 0.34 - pair * 0.34;
    const zOff = -0.36 - pair * 0.14;
    const pairScale = wingSpanScale * (pair === 0 ? 1.0 : 0.78);

    const lwPivot = new THREE.Group();
    lwPivot.position.set(-0.42, yOff, zOff);
    addOutlinedMesh(lwPivot, wingBladeGeo, wingMat, outlineMat, [-1.1 * pairScale, 0.1, -0.15], [0, 0.22, 0.12], [pairScale, pairScale, pairScale]);
    bodyRoot.add(lwPivot);
    leftWings.push(lwPivot);

    const rwPivot = new THREE.Group();
    rwPivot.position.set(0.42, yOff, zOff);
    addOutlinedMesh(rwPivot, wingBladeGeo, wingMat, outlineMat, [1.1 * pairScale, 0.1, -0.15], [0, -0.22, -0.12], [-pairScale, pairScale, pairScale]);
    bodyRoot.add(rwPivot);
    rightWings.push(rwPivot);
  }

  // Articulated Tail with Glowing Crystal Tip
  tailPivot.position.set(0, -0.22, isQuad ? -0.82 : -0.45);
  addOutlinedMesh(tailPivot, coneGeo, primaryMat, outlineMat, [0, -0.08, -0.58], [-Math.PI / 2 - 0.18, 0, 0], [0.42, 0.95, 0.42]);
  addOutlinedMesh(tailPivot, octGeo, accentMat, outlineMat, [0, 0.05, -1.16], [0, 0, 0], [0.32, 0.32, 0.45], false);
  bodyRoot.add(tailPivot);

  // Sovereign / Fusion / Raijin Celestial Halo Ring
  if (species.stage === 'Sovereign' || species.id === 'MON_014' || species.id === 'MON_023C') {
    const ringGeo = new THREE.TorusGeometry(1.18, 0.08, 10, 32);
    disposables.push(ringGeo);
    haloRing = new THREE.Mesh(ringGeo, accentMat);
    haloRing.position.set(0, 0.55, -0.78);
    bodyRoot.add(haloRing);
  }

  // Named Bone Sockets (Blueprint Section 4.D)
  const socketMouth = new THREE.Object3D();
  socketMouth.name = 'socket_mouth';
  socketMouth.position.set(0, 0.08, 0.85);
  headPivot.add(socketMouth);

  const socketWeaponR = new THREE.Object3D();
  socketWeaponR.name = 'socket_weapon_r';
  socketWeaponR.position.set(0.24, -0.58, 1.55);
  rightArmPivot.add(socketWeaponR);

  const socketCore = new THREE.Object3D();
  socketCore.name = 'socket_core';
  socketCore.position.set(0, 0.15, 0.62);
  bodyRoot.add(socketCore);

  // Normalize overall height cleanly to species.targetHeight (2.2u / 3.2u / 4.2u / 5.0u)
  const rawBox = new THREE.Box3().setFromObject(bodyRoot);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const scaleFactor = species.targetHeight / Math.max(rawSize.y, 0.5);
  bodyRoot.scale.setScalar(scaleFactor);

  return {
    root,
    sockets: {
      socket_mouth: socketMouth,
      socket_weapon_r: socketWeaponR,
      socket_core: socketCore,
    },
    parts: {
      bodyRoot,
      headPivot,
      leftWings,
      rightWings,
      rightArmPivot,
      leftArmPivot,
      tailPivot,
      haloRing,
    },
    disposables,
  };
}
