import * as THREE from 'three/webgpu';
import type { AerialPoseInput } from './MonsterEntity';

interface RigBoneMap {
  hip?: THREE.Object3D;
  pelvis?: THREE.Object3D;
  waist?: THREE.Object3D;
  spine01?: THREE.Object3D;
  spine02?: THREE.Object3D;
  neck?: THREE.Object3D;
  head?: THREE.Object3D;
  lClav?: THREE.Object3D;
  lUpper?: THREE.Object3D;
  lFore?: THREE.Object3D;
  rClav?: THREE.Object3D;
  rUpper?: THREE.Object3D;
  rFore?: THREE.Object3D;
  lThigh?: THREE.Object3D;
  lCalf?: THREE.Object3D;
  lFoot?: THREE.Object3D;
  rThigh?: THREE.Object3D;
  rCalf?: THREE.Object3D;
  rFoot?: THREE.Object3D;
}

const BONE_ALIASES: Record<keyof RigBoneMap, readonly string[]> = {
  hip: ['hip', 'hips', 'mixamorighips'],
  pelvis: ['pelvis'],
  waist: ['waist'],
  spine01: ['spine01', 'spine1', 'spine'],
  spine02: ['spine02', 'spine2', 'chest'],
  neck: ['necktwist01', 'neck', 'mixamorigneck'],
  head: ['head', 'mixamorighead'],
  lClav: ['l_clavicle', 'leftshoulder', 'mixamorigleftshoulder'],
  lUpper: ['l_upperarm', 'leftarm', 'mixamorigleftarm'],
  lFore: ['l_forearm', 'leftforearm', 'mixamorigleftforearm'],
  rClav: ['r_clavicle', 'rightshoulder', 'mixamorigrightshoulder'],
  rUpper: ['r_upperarm', 'rightarm', 'mixamorigrightarm'],
  rFore: ['r_forearm', 'rightforearm', 'mixamorigrightforearm'],
  lThigh: ['l_thigh', 'leftupleg', 'mixamorigleftupleg'],
  lCalf: ['l_calf', 'leftleg', 'mixamorigleftleg'],
  lFoot: ['l_foot', 'leftfoot', 'mixamorigleftfoot'],
  rThigh: ['r_thigh', 'rightupleg', 'mixamorigrightupleg'],
  rCalf: ['r_calf', 'rightleg', 'mixamorigrightleg'],
  rFoot: ['r_foot', 'rightfoot', 'mixamorigrightfoot'],
};

// Character space: +Z = forward (snout), +Y = up, +X = character's left
const CHAR_PITCH_AXIS = new THREE.Vector3(1, 0, 0); // +angle pitches nose DOWN/forward
const CHAR_YAW_AXIS = new THREE.Vector3(0, 1, 0); // +angle turns left
const CHAR_ROLL_AXIS = new THREE.Vector3(0, 0, 1); // +angle rolls right wing down

const AIRBORNE_LEG_TRACK_RE = /(thigh|calf|foot|toe|knee|upleg|leg)/i;

/**
 * Locks horizontal XZ root-motion tracks AND strips ground-stepping leg/foot tracks from
 * airborne `idle`/`fly` clips so hovering & flying monsters never look like they are walking in mid-air.
 */
export function lockClipHorizontalRoot(clip: THREE.AnimationClip, stripLegWalk = false): void {
  const kept: THREE.KeyframeTrack[] = [];
  for (const track of clip.tracks) {
    const lower = track.name.toLowerCase();
    if (stripLegWalk && lower.endsWith('.quaternion') && AIRBORNE_LEG_TRACK_RE.test(lower)) {
      continue;
    }
    if (lower.endsWith('.position') && track.values.length >= 3) {
      const x0 = track.values[0];
      const z0 = track.values[2];
      for (let i = 0; i < track.values.length; i += 3) {
        track.values[i] = x0;
        track.values[i + 2] = z0;
      }
    }
    kept.push(track);
  }
  clip.tracks = kept;
}

/**
 * Axis-independent Character-Space Procedural Skeletal Flight Animator.
 * Runs AFTER AnimationMixer.update(dt) to animate spine, head, arms, legs, and knees
 * dynamically across all 6 aerial flight directions (hover, forward, dash, backpedal,
 * left/right strafe, ascend, descend) so GLB monsters truly FLY instead of looking dragged.
 */
export class SkeletalFlightAnimator {
  private bones: RigBoneMap = {};
  private restQuats = new Map<keyof RigBoneMap, THREE.Quaternion>();
  private hasBones = false;
  private isMixamo = false;

  // Smoothed flight blend parameters
  private sFwd = 0;
  private sStrafe = 0;
  private sVert = 0;
  private sDash = 0;
  private sActionMask = 1;

  private readonly tmpHostQ = new THREE.Quaternion();
  private readonly tmpParentQ = new THREE.Quaternion();
  private readonly tmpDeltaQ = new THREE.Quaternion();
  private readonly identityQ = new THREE.Quaternion();
  private readonly tmpAxis = new THREE.Vector3();

  public bind(sceneRoot: THREE.Object3D): void {
    this.bones = {};
    this.restQuats.clear();
    this.hasBones = false;
    this.isMixamo = false;
    const nodes: Array<{ lower: string; obj: THREE.Object3D }> = [];
    sceneRoot.traverse((obj) => {
      if (obj.name) {
        const lower = obj.name.toLowerCase().replace(/:/g, '');
        if (lower.includes('mixamorig')) this.isMixamo = true;
        nodes.push({ lower, obj });
      }
    });

    for (const key of Object.keys(BONE_ALIASES) as Array<keyof RigBoneMap>) {
      for (const alias of BONE_ALIASES[key]) {
        const hit = nodes.find((n) => n.lower === alias);
        if (hit) {
          this.bones[key] = hit.obj;
          this.restQuats.set(key, hit.obj.quaternion.clone());
          this.hasBones = true;
          break;
        }
      }
    }
  }

  public clear(): void {
    this.bones = {};
    this.restQuats.clear();
    this.hasBones = false;
  }

  public apply(
    dt: number,
    _elapsed: number,
    hostRoot: THREE.Object3D,
    flight: AerialPoseInput,
    isActionActive: boolean,
    nativeFlyPlaying = false,
    groundedIdle = false,
  ): void {
    if (!this.hasBones) return;

    const k = Math.min(1, dt * 10);
    const targetFwd = Math.max(-1, Math.min(1, flight.forwardSpeed / 22));
    const targetStrafe = Math.max(-1, Math.min(1, flight.strafeSpeed / 22));
    const targetVert = Math.max(-1, Math.min(1, flight.verticalSpeed / 16));
    const targetDash = flight.dashing ? 1 : 0;
    const targetMask = isActionActive ? 0.14 : nativeFlyPlaying ? 0.42 : 1.0;

    this.sFwd += (targetFwd - this.sFwd) * k;
    this.sStrafe += (targetStrafe - this.sStrafe) * k;
    this.sVert += (targetVert - this.sVert) * k;
    this.sDash += (targetDash - this.sDash) * Math.min(1, dt * 8);
    this.sActionMask += (targetMask - this.sActionMask) * Math.min(1, dt * 12);

    const w = this.sActionMask;
    const fwdPos = Math.max(0, this.sFwd);
    const backPos = Math.max(0, -this.sFwd);
    const speedMag = Math.min(1, flight.speed / 26);

    hostRoot.updateMatrixWorld(true);
    hostRoot.getWorldQuaternion(this.tmpHostQ);

    // 1. Crisp, Solid, Non-Elastic Torso & Neck Lean (ZERO rubbery sine flutter or waist shearing!)
    const spineW = groundedIdle ? 0 : (nativeFlyPlaying ? 0.22 : 0.42) * w;
    if (spineW > 0.01) {
      const spinePitch = (fwdPos * 0.16 + this.sDash * 0.12 - backPos * 0.14 - this.sVert * 0.08) * spineW;
      const spineRoll = (this.sStrafe * 0.08) * spineW;
      this.rotateBone(this.bones.spine01, CHAR_PITCH_AXIS, spinePitch);
      this.rotateBone(this.bones.spine01, CHAR_ROLL_AXIS, spineRoll);
      const headCounter = (-fwdPos * 0.24 - this.sDash * 0.16 + backPos * 0.1) * spineW;
      this.rotateBone(this.bones.head, CHAR_PITCH_AXIS, headCounter);
      this.rotateBone(this.bones.head, CHAR_YAW_AXIS, -this.sStrafe * 0.06 * spineW);
    }

    // 2. Arms — minimal, firm outward clearance (no leg clipping, ZERO elastic over-rotation or flutter!)
    if (this.isMixamo && !isActionActive && !nativeFlyPlaying) {
      if (this.bones.lFore) this.bones.lFore.quaternion.slerp(this.identityQ, 0.48);
      if (this.bones.rFore) this.bones.rFore.quaternion.slerp(this.identityQ, 0.48);
    }

    const armFlareOut = groundedIdle
      ? (this.isMixamo ? 0.14 : 0.22)
      : ((this.isMixamo ? 0.16 : 0.22) + speedMag * 0.1 + backPos * 0.14) * (nativeFlyPlaying ? 0.35 : w);
    const armSweepBack = groundedIdle ? 0.03 : (0.06 + fwdPos * 0.22 + this.sDash * 0.16 - backPos * 0.28) * (nativeFlyPlaying ? 0.35 : w);

    this.rotateBone(this.bones.lUpper, CHAR_ROLL_AXIS, +armFlareOut);
    this.rotateBone(this.bones.lUpper, CHAR_PITCH_AXIS, armSweepBack);
    this.rotateBone(this.bones.rUpper, CHAR_ROLL_AXIS, -armFlareOut);
    this.rotateBone(this.bones.rUpper, CHAR_PITCH_AXIS, armSweepBack);

    // 3. Legs — solid natural stance in Showcase Idle; poised, subtle hover stance in Arena (no rubber knee curl!)
    if (!isActionActive) {
      for (const legKey of ['lThigh', 'lCalf', 'lFoot', 'rThigh', 'rCalf', 'rFoot'] as const) {
        const b = this.bones[legKey];
        const rq = this.restQuats.get(legKey);
        if (b && rq) b.quaternion.copy(rq);
      }
    }
    if (groundedIdle) return;

    const legW = isActionActive ? 0.12 : nativeFlyPlaying ? 0.35 : 0.72;
    const lThighPitch = (-0.22 * (1 - fwdPos * 0.7) + fwdPos * 0.22 + this.sDash * 0.16 - backPos * 0.2) * legW;
    const lCalfBend = (0.36 * (1 - this.sDash * 0.5) + backPos * 0.16) * legW;
    const rThighPitch = (0.1 + fwdPos * 0.24 + this.sDash * 0.18 - backPos * 0.14) * legW;
    const rCalfBend = (0.18 * (1 - this.sDash * 0.4)) * legW;

    this.rotateBone(this.bones.lThigh, CHAR_PITCH_AXIS, lThighPitch);
    this.rotateBone(this.bones.lCalf, CHAR_PITCH_AXIS, lCalfBend);
    this.rotateBone(this.bones.lFoot, CHAR_PITCH_AXIS, (0.22 + speedMag * 0.15) * legW);
    this.rotateBone(this.bones.rThigh, CHAR_PITCH_AXIS, rThighPitch);
    this.rotateBone(this.bones.rCalf, CHAR_PITCH_AXIS, rCalfBend);
    this.rotateBone(this.bones.rFoot, CHAR_PITCH_AXIS, (0.26 + speedMag * 0.15) * legW);
  }

  private rotateBone(bone: THREE.Object3D | undefined, charAxis: THREE.Vector3, angleRad: number): void {
    if (!bone || !bone.parent || Math.abs(angleRad) < 0.001) return;
    bone.parent.getWorldQuaternion(this.tmpParentQ);
    this.tmpAxis.copy(charAxis).applyQuaternion(this.tmpHostQ);
    this.tmpAxis.applyQuaternion(this.tmpParentQ.invert()).normalize();
    this.tmpDeltaQ.setFromAxisAngle(this.tmpAxis, angleRad);
    bone.quaternion.premultiply(this.tmpDeltaQ);
    bone.updateMatrixWorld(true);
  }
}
