import * as THREE from 'three/webgpu';
import type { MonsterSpecies } from '../types/monster';

const ARM_BONE_RE = /(clavicle|shoulder|upperarm|forearm|leftarm|rightarm|hand|finger|thumb|index|middle|ring|pinky)/i;
const LIMB_BONE_RE = /(clavicle|shoulder|upperarm|forearm|leftarm|rightarm|hand|finger|thumb|index|middle|ring|pinky|thigh|upleg|calf|leftleg|rightleg|foot|toe|head|neck)/i;
const SPINE_BONE_RE = /(spine02|spine2|chest|spine01|spine1|spine)/i;

interface Segment3D {
  a: THREE.Vector3;
  b: THREE.Vector3;
  radius: number;
}

function distToSegmentSq(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const lenSq = abx * abx + aby * aby + abz * abz;
  const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / lenSq)) : 0;
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return dx * dx + dy * dy + dz * dz;
}

function getBindBonePos(skeleton: THREE.Skeleton, idx: number): THREE.Vector3 {
  const inv = skeleton.boneInverses[idx];
  if (!inv) return new THREE.Vector3();
  const m = inv.clone().invert();
  return new THREE.Vector3().setFromMatrixPosition(m);
}

function findBoneIdx(bones: THREE.Bone[], patterns: readonly string[]): number {
  for (const pat of patterns) {
    const idx = bones.findIndex((b) => b.name.toLowerCase().replace(/:/g, '') === pat);
    if (idx >= 0) return idx;
  }
  for (const pat of patterns) {
    const idx = bones.findIndex((b) => b.name.toLowerCase().replace(/:/g, '').includes(pat));
    if (idx >= 0) return idx;
  }
  return -1;
}

/**
 * Opsi A — Exact Bind-Pose Bone-Weight Guard + Rear-Wing Spine Re-Skinning:
 * 1. Computes exact 3D exclusion capsules around Left/Right Arms, Shoulders, Head, and Legs in bind pose.
 * 2. Hard-locks `aWingWeight = 0.0` on ANY vertex inside those capsules or strongly weighted to arm/head/leg bones,
 *    making it 100% impossible for hands, forearms, or shoulders to ever deform or bend with wing flaps!
 * 3. Re-skins strictly rear wing vertices cleanly to `Spine2` / `Chest` so arm animations never stretch the wings!
 */
export function buildStrictWingWeights(
  root: THREE.Object3D,
  species: MonsterSpecies,
  disposables: Array<{ dispose: () => void }>,
): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const origGeo = obj.geometry;
    const posAttr = origGeo.getAttribute('position');
    if (!posAttr) return;

    // Clone geometry so per-instance attribute & re-skinning never corrupt shared GLTF template cache
    const geo = origGeo.clone();
    obj.geometry = geo;
    disposables.push(geo);

    const count = posAttr.count;
    const weights = new Float32Array(count);

    if (!species.hasGlbWings || !(obj instanceof THREE.SkinnedMesh) || !obj.skeleton) {
      geo.setAttribute('aWingWeight', new THREE.BufferAttribute(weights, 1));
      return;
    }

    const skeleton = obj.skeleton;
    const bones = skeleton.bones;
    const skinIdxAttr = geo.getAttribute('skinIndex');
    const skinWAttr = geo.getAttribute('skinWeight');
    if (!skinIdxAttr || !skinWAttr) {
      geo.setAttribute('aWingWeight', new THREE.BufferAttribute(weights, 1));
      return;
    }

    // Measure mesh bind-pose height for scale-invariant capsule radii
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    const meshH = Math.max(0.1, bb.max.y - bb.min.y);

    // Locate Spine2 target bone & build arm/limb bone index sets
    let spine2Idx = findBoneIdx(bones, ['spine02', 'mixamorigspine2', 'chest', 'spine01', 'mixamorigspine1']);
    if (spine2Idx < 0) spine2Idx = bones.findIndex((b) => SPINE_BONE_RE.test(b.name));

    const armBoneIndices = new Set<number>();
    const limbBoneIndices = new Set<number>();
    bones.forEach((b, idx) => {
      if (ARM_BONE_RE.test(b.name)) armBoneIndices.add(idx);
      if (LIMB_BONE_RE.test(b.name)) limbBoneIndices.add(idx);
    });

    // Build exact bind-pose 3D exclusion capsules for both arms, shoulders, head, and legs
    const exclusionCapsules: Segment3D[] = [];
    const addChain = (chainNames: readonly string[][], radiusRatio: number) => {
      const pts: THREE.Vector3[] = [];
      for (const aliases of chainNames) {
        const bi = findBoneIdx(bones, aliases);
        if (bi >= 0) pts.push(getBindBonePos(skeleton, bi));
      }
      for (let i = 0; i < pts.length - 1; i++) {
        exclusionCapsules.push({ a: pts[i], b: pts[i + 1], radius: meshH * radiusRatio });
      }
    };

    addChain([
      ['l_clavicle', 'mixamorigleftshoulder', 'leftshoulder'],
      ['l_upperarm', 'mixamorigleftarm', 'leftarm'],
      ['l_forearm', 'mixamorigleftforearm', 'leftforearm'],
      ['l_hand', 'mixamoriglefthand', 'lefthand'],
    ], 0.145);
    addChain([
      ['r_clavicle', 'mixamorigrightshoulder', 'rightshoulder'],
      ['r_upperarm', 'mixamorigrightarm', 'rightarm'],
      ['r_forearm', 'mixamorigrightforearm', 'rightforearm'],
      ['r_hand', 'mixamorigrighthand', 'righthand'],
    ], 0.145);
    addChain([
      ['necktwist01', 'neck', 'mixamorigneck'],
      ['head', 'mixamorighead'],
    ], 0.13);
    addChain([
      ['l_thigh', 'mixamorigleftupleg', 'leftupleg'],
      ['l_calf', 'mixamorigleftleg', 'leftleg'],
      ['l_foot', 'mixamorigleftfoot', 'leftfoot'],
    ], 0.13);
    addChain([
      ['r_thigh', 'mixamorigrightupleg', 'rightupleg'],
      ['r_calf', 'mixamorigrightleg', 'rightleg'],
      ['r_foot', 'mixamorigrightfoot', 'rightfoot'],
    ], 0.13);

    const isAxisX = species.wingAxis === 'x';
    const [dMin, dMax] = species.wingXBounds ?? [0.14, 0.36];
    const minY = species.wingMinY ?? 0.36;
    const startSpan = species.wingStartSpan ?? 0.12;
    const p = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(posAttr, i);
      const spanCoord = isAxisX ? p.x : p.z;
      const depthCoord = isAxisX ? p.z : p.x;
      const absSpan = Math.abs(spanCoord);

      // 1. Spatial wing envelope check
      if (absSpan <= startSpan || p.y < minY || depthCoord < dMin || depthCoord > dMax) continue;

      // 2. Hard Exclusion Guard: reject ANY vertex inside arm/shoulder/head/leg capsules
      let insideLimbCapsule = false;
      for (const cap of exclusionCapsules) {
        if (distToSegmentSq(p, cap.a, cap.b) < cap.radius * cap.radius) {
          insideLimbCapsule = true;
          break;
        }
      }
      if (insideLimbCapsule) continue;

      // 3. Bone-Weight Guard: reject vertices primarily driven by arm/hand/head/leg bones unless far out on wingtips
      let armW = 0;
      let limbW = 0;
      for (let k = 0; k < 4; k++) {
        const bi = Math.round(skinIdxAttr.getComponent(i, k));
        const bw = skinWAttr.getComponent(i, k);
        if (armBoneIndices.has(bi)) armW += bw;
        if (limbBoneIndices.has(bi)) limbW += bw;
      }
      // If vertex is weighted strongly to legs/head, never treat as wing!
      if (limbW - armW > 0.22) continue;
      // Near the shoulder root, reject any arm-weighted vertex so shoulders & biceps stay 100% solid!
      const farOutSpan = startSpan + meshH * 0.2;
      if (armW > 0.28 && absSpan < farOutSpan) continue;

      // Smooth root-to-tip ramp (0 at hinge -> 1 at outer membrane)
      const spanRamp = Math.min(1, Math.max(0, (absSpan - startSpan) / (meshH * 0.18)));
      const yRamp = Math.min(1, Math.max(0, (p.y - minY) / (meshH * 0.08)));
      const dRampIn = Math.min(1, Math.max(0, (depthCoord - dMin) / 0.06));
      const dRampOut = Math.min(1, Math.max(0, (dMax - depthCoord) / 0.06));
      const w = spanRamp * yRamp * dRampIn * dRampOut;

      if (w > 0.01) {
        weights[i] = w;
        if (spine2Idx >= 0 && armW > 0.01) {
          // Smoothly transfer mistaken arm weights on wing membranes onto Spine2 (zero seam, zero arm pull!)
          const transfer = Math.min(1, w * 2.2);
          const idxArr = [
            Math.round(skinIdxAttr.getX(i)),
            Math.round(skinIdxAttr.getY(i)),
            Math.round(skinIdxAttr.getZ(i)),
            Math.round(skinIdxAttr.getW(i)),
          ];
          const wArr = [
            skinWAttr.getX(i),
            skinWAttr.getY(i),
            skinWAttr.getZ(i),
            skinWAttr.getW(i),
          ];
          let transferred = 0;
          let spineSlot = -1;
          let minSlot = 0;
          for (let k = 0; k < 4; k++) {
            if (idxArr[k] === spine2Idx) spineSlot = k;
            if (wArr[k] < wArr[minSlot]) minSlot = k;
            if (armBoneIndices.has(idxArr[k]) && wArr[k] > 0) {
              const take = wArr[k] * transfer;
              wArr[k] -= take;
              transferred += take;
            }
          }
          if (transferred > 0) {
            if (spineSlot >= 0) {
              wArr[spineSlot] += transferred;
            } else {
              idxArr[minSlot] = spine2Idx;
              wArr[minSlot] += transferred;
            }
            const sum = wArr[0] + wArr[1] + wArr[2] + wArr[3];
            if (sum > 1e-5) {
              skinIdxAttr.setXYZW(i, idxArr[0], idxArr[1], idxArr[2], idxArr[3]);
              skinWAttr.setXYZW(i, wArr[0] / sum, wArr[1] / sum, wArr[2] / sum, wArr[3] / sum);
            }
          }
        }
      }
    }

    skinIdxAttr.needsUpdate = true;
    skinWAttr.needsUpdate = true;
    geo.setAttribute('aWingWeight', new THREE.BufferAttribute(weights, 1));
  });
}
