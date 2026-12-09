import * as THREE from 'three/webgpu';
import type { CameraDistancePreset, InputState } from '../types/arena';
import type { TowerObstacle } from '../types/combat';
import { ARENA_CONSTANTS } from './biomes';
import { resolveEntitySolidCollisions } from './combat/arenaTowers';
import { getTerrainSurfaceY } from './terrainField';

const PRESET_DISTANCES: Record<CameraDistancePreset, number> = {
  close: 14.5,
  mid: 20.5,
  wide: 29.0,
};
const PRESET_ORDER: readonly CameraDistancePreset[] = ['mid', 'wide', 'close'];

export interface FlightStepOutput {
  speed: number;
  forwardSpeed: number;
  strafeSpeed: number;
  verticalSpeed: number;
  dashing: boolean;
  forcefieldProximity: number;
  dashStarted: boolean;
  hitBarrier: boolean;
}

const LOCK_YAW_DEADZONE = 0.28; // ~16 deg comfort deadzone so boss sidesteps never whip the camera
const LOCK_MAX_YAW_RATE = 2.6; // rad/s smooth angular cap during soft lock-on

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * AAA Action-RPG Aerial Flight & Camera Controller (Genshin Impact / Elden Ring inspired):
 * - Default Free-Orbit Camera (mouse drag / right-stick full 360° control, zero forced whipping!)
 * - Optional Smooth Deadzone Lock-On (`Tab` / Middle-Click) with mouse nudge & capped turn rate
 * - Solid 3D sliding collisions against castles, cottages, Torii pillars, SkyOak trees & opponent
 */
export class FlightCameraController {
  public readonly velocity = new THREE.Vector3();
  public lockOnEnabled = false;

  private freeCamYaw = 0;
  private freeCamPitch = 0.21;
  private lockCamYaw = 0;
  private lockYawOffset = 0;
  private camDistance = PRESET_DISTANCES.mid;
  private targetCamDistance = PRESET_DISTANCES.mid;
  private cameraPreset: CameraDistancePreset = 'mid';
  private dashBurstRemaining = 0;
  private dashCooldown = 0;
  private readonly dashBurstDir = new THREE.Vector3(0, 0, -1);

  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpMove = new THREE.Vector3();
  private readonly tmpCamTarget = new THREE.Vector3();
  private readonly tmpLookTarget = new THREE.Vector3();
  private readonly tmpToTarget = new THREE.Vector3();
  private readonly tmpFaceFwd = new THREE.Vector3();
  private readonly tmpFaceRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);

  public setLockOn(enabled: boolean): void {
    if (this.lockOnEnabled === enabled) return;
    if (enabled) {
      this.lockCamYaw = this.freeCamYaw;
      this.lockYawOffset = 0;
    } else {
      this.freeCamYaw = wrapAngle(this.lockCamYaw + this.lockYawOffset);
      this.lockYawOffset = 0;
    }
    this.lockOnEnabled = enabled;
  }

  public cycleCameraPreset(): CameraDistancePreset {
    const idx = PRESET_ORDER.indexOf(this.cameraPreset);
    this.cameraPreset = PRESET_ORDER[(idx + 1) % PRESET_ORDER.length];
    this.targetCamDistance = PRESET_DISTANCES[this.cameraPreset];
    return this.cameraPreset;
  }

  public getCameraPreset(): CameraDistancePreset {
    return this.cameraPreset;
  }

  public getDashCooldown(): number {
    return Number(Math.max(0, this.dashCooldown).toFixed(1));
  }

  public isEvadeDashing(): boolean {
    return this.dashBurstRemaining > 0.02;
  }

  public resetView(): void {
    this.velocity.set(0, 0, 0);
    this.freeCamYaw = 0;
    this.freeCamPitch = 0.21;
    this.lockCamYaw = 0;
    this.lockYawOffset = 0;
  }

  public step(
    dt: number,
    input: InputState,
    camera: THREE.PerspectiveCamera,
    playerObj: THREE.Object3D,
    targetPos: THREE.Vector3,
    solidObstacles: readonly TowerObstacle[] = [],
    playerHeight = 4.0,
    enemyHeight = 5.8,
  ): FlightStepOutput {
    if (this.lockOnEnabled) {
      this.lockYawOffset = Math.max(-0.68, Math.min(0.68, this.lockYawOffset + input.cameraYawDelta));
      if (Math.abs(input.cameraYawDelta) < 0.0005) {
        this.lockYawOffset *= Math.exp(-1.8 * dt);
      }
    } else {
      this.freeCamYaw = wrapAngle(this.freeCamYaw + input.cameraYawDelta);
    }
    this.freeCamPitch = Math.max(-0.34, Math.min(0.95, this.freeCamPitch + input.cameraPitchDelta));
    if (Math.abs(input.zoomDelta) > 0.001) {
      this.targetCamDistance = Math.max(11.0, Math.min(42.0, this.targetCamDistance + input.zoomDelta * 1.15));
      this.cameraPreset = this.targetCamDistance < 17.5 ? 'close' : this.targetCamDistance > 25.0 ? 'wide' : 'mid';
    }
    this.camDistance += (this.targetCamDistance - this.camDistance) * Math.min(1, dt * 8.5);

    camera.getWorldDirection(this.tmpForward);
    this.tmpForward.y = 0;
    if (this.tmpForward.lengthSq() < 0.0001) this.tmpForward.set(0, 0, -1);
    else this.tmpForward.normalize();
    this.tmpRight.crossVectors(this.tmpForward, this.tmpUp).normalize();

    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.dashBurstRemaining > 0) this.dashBurstRemaining = Math.max(0, this.dashBurstRemaining - dt);

    this.tmpMove
      .set(0, 0, 0)
      .addScaledVector(this.tmpRight, input.moveX)
      .addScaledVector(this.tmpForward, input.moveZ);
    if (this.tmpMove.lengthSq() > 1) this.tmpMove.normalize();

    let dashStarted = false;
    if (input.triggerDashBurst && this.dashCooldown <= 0) {
      dashStarted = true;
      this.dashBurstRemaining = 0.28;
      this.dashCooldown = 1.15;
      // Burst along WASD + vertical input, or straight ahead along camera look if idle
      if (this.tmpMove.lengthSq() > 0.04 || Math.abs(input.vertical) > 0.05) {
        this.dashBurstDir.set(this.tmpMove.x, input.vertical * 0.55, this.tmpMove.z).normalize();
      } else {
        this.dashBurstDir.copy(this.tmpForward).normalize();
      }
      this.velocity.copy(this.dashBurstDir).multiplyScalar(78.0);
    }

    const inBurst = this.dashBurstRemaining > 0;
    const maxSpeed = input.dash ? 40.0 : 23.0;
    if (inBurst) {
      this.velocity.lerp(this.dashBurstDir.clone().multiplyScalar(68.0), Math.min(1, dt * 16));
    } else {
      const accel = 1 - Math.exp(-8.2 * dt);
      this.velocity.x += (this.tmpMove.x * maxSpeed - this.velocity.x) * accel;
      this.velocity.y += (input.vertical * (input.dash ? 24.0 : 16.0) - this.velocity.y) * accel;
      this.velocity.z += (this.tmpMove.z * maxSpeed - this.velocity.z) * accel;
    }

    const pos = playerObj.position;
    pos.addScaledVector(this.velocity, dt);
    const minGroundY = Math.max(ARENA_CONSTANTS.MIN_ALTITUDE, getTerrainSurfaceY(pos.x, pos.z) + 2.8);
    pos.y = Math.max(minGroundY, Math.min(ARENA_CONSTANTS.MAX_ALTITUDE, pos.y));

    // 1. Solid 3D collision against intact castles, cottages, Torii pillars, trees, & opponent
    const playerRadius = Math.max(1.35, playerHeight * 0.36);
    const playerHalfH = Math.max(1.2, playerHeight * 0.48);
    const enemyRadius = Math.max(1.6, enemyHeight * 0.34);
    resolveEntitySolidCollisions(
      pos,
      this.velocity,
      playerRadius,
      playerHalfH,
      solidObstacles,
      targetPos,
      enemyRadius,
    );

    const radial = Math.hypot(pos.x, pos.z);
    let hitBarrier = false;
    if (radial > ARENA_CONSTANTS.CAGE_RADIUS) {
      pos.x *= ARENA_CONSTANTS.CAGE_RADIUS / radial;
      pos.z *= ARENA_CONSTANTS.CAGE_RADIUS / radial;
      hitBarrier = true;
    }
    const forcefieldProximity = Math.max(
      0,
      Math.min(1, (radial - (ARENA_CONSTANTS.CAGE_RADIUS - 10)) / 10),
    );

    const speed = this.velocity.length();
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);

    // 2. Character facing: Lock-On faces opponent; Free Camera smoothly turns toward flight direction
    if (this.lockOnEnabled) {
      this.tmpToTarget.subVectors(targetPos, pos);
      const targetYaw = Math.atan2(this.tmpToTarget.x, this.tmpToTarget.z) - input.moveX * 0.14;
      playerObj.rotation.y += wrapAngle(targetYaw - playerObj.rotation.y) * Math.min(1, dt * 10.5);
    } else if (horizSpeed > 0.75) {
      const moveYaw = Math.atan2(this.velocity.x, this.velocity.z);
      playerObj.rotation.y += wrapAngle(moveYaw - playerObj.rotation.y) * Math.min(1, dt * 9.5);
    }

    // Decompose velocity into monster's character-space forward (+Z) and right axes
    this.tmpFaceFwd.set(Math.sin(playerObj.rotation.y), 0, Math.cos(playerObj.rotation.y));
    this.tmpFaceRight.crossVectors(this.tmpFaceFwd, this.tmpUp).normalize();
    const forwardSpeed = this.velocity.x * this.tmpFaceFwd.x + this.velocity.z * this.tmpFaceFwd.z;
    const strafeSpeed = this.velocity.x * this.tmpFaceRight.x + this.velocity.z * this.tmpFaceRight.z;
    const dashing = inBurst || (input.dash && speed > 4.0);

    // 3. Camera positioning: Pulled-back cinematic framing scaling cleanly with monster height
    const camLerp = 1 - Math.exp(-8.0 * dt);
    const dynamicDist = this.camDistance + playerHeight * 0.65 + (dashing ? 2.4 : 0);

    if (this.lockOnEnabled) {
      // Soft Deadzone Lock-On: only rotate smoothly when Boss drifts past +-16 deg comfort zone
      this.tmpToTarget.subVectors(pos, targetPos);
      const desiredYaw = Math.atan2(this.tmpToTarget.x, this.tmpToTarget.z);
      const yawErr = wrapAngle(desiredYaw - this.lockCamYaw);
      if (Math.abs(yawErr) > LOCK_YAW_DEADZONE) {
        const excess = yawErr - Math.sign(yawErr) * LOCK_YAW_DEADZONE;
        const stepYaw = Math.sign(excess) * Math.min(Math.abs(excess), LOCK_MAX_YAW_RATE * dt);
        this.lockCamYaw = wrapAngle(this.lockCamYaw + stepYaw);
      }

      const activeYaw = this.lockCamYaw + this.lockYawOffset;
      const cosP = Math.cos(this.freeCamPitch);
      const camBackX = Math.sin(activeYaw);
      const camBackZ = Math.cos(activeYaw);
      const rightX = camBackZ;
      const rightZ = -camBackX;

      const camX = pos.x + camBackX * cosP * dynamicDist + rightX * 2.2;
      const camZ = pos.z + camBackZ * cosP * dynamicDist + rightZ * 2.2;
      const floorCamY = Math.max(3.6, getTerrainSurfaceY(camX, camZ) + 2.5);
      this.tmpCamTarget.set(
        camX,
        Math.max(floorCamY, pos.y + Math.sin(this.freeCamPitch) * dynamicDist + 2.3),
        camZ,
      );
      this.resolveCameraObstacles(this.tmpCamTarget, solidObstacles);
      camera.position.lerp(this.tmpCamTarget, camLerp);

      this.tmpLookTarget.lerpVectors(pos, targetPos, 0.24);
      this.tmpLookTarget.y += 1.6;
      camera.lookAt(this.tmpLookTarget);
    } else {
      // Default Free-Orbit Over-the-Shoulder Camera (spacious panoramic sightline!)
      const cosP = Math.cos(this.freeCamPitch);
      const camBackX = Math.sin(this.freeCamYaw);
      const camBackZ = Math.cos(this.freeCamYaw);
      const rightX = camBackZ;
      const rightZ = -camBackX;

      const camX = pos.x + camBackX * cosP * dynamicDist + rightX * 1.6;
      const camZ = pos.z + camBackZ * cosP * dynamicDist + rightZ * 1.6;
      const floorCamY = Math.max(3.4, getTerrainSurfaceY(camX, camZ) + 2.4);
      this.tmpCamTarget.set(
        camX,
        Math.max(floorCamY, pos.y + Math.sin(this.freeCamPitch) * dynamicDist + 2.15),
        camZ,
      );
      this.resolveCameraObstacles(this.tmpCamTarget, solidObstacles);
      camera.position.lerp(this.tmpCamTarget, camLerp);

      this.tmpLookTarget.set(
        pos.x - camBackX * 10.5 + rightX * 0.9,
        pos.y + 1.55 - Math.sin(this.freeCamPitch) * 2.6,
        pos.z - camBackZ * 10.5 + rightZ * 0.9,
      );
      camera.lookAt(this.tmpLookTarget);
    }

    // Dynamic FOV punch when dashing or flying fast
    const targetFov = dashing ? 69 : 58 + Math.min(5.0, speed * 0.16);
    if (Math.abs(camera.fov - targetFov) > 0.04) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 7.0);
      camera.updateProjectionMatrix();
    }

    return {
      speed,
      forwardSpeed,
      strafeSpeed,
      verticalSpeed: this.velocity.y,
      dashing,
      forcefieldProximity,
      dashStarted,
      hitBarrier,
    };
  }

  private resolveCameraObstacles(camPos: THREE.Vector3, obstacles: readonly TowerObstacle[]): void {
    for (const t of obstacles) {
      if (camPos.y > t.height + 2.2) continue;
      const dx = camPos.x - t.x;
      const dz = camPos.z - t.z;
      const dist = Math.hypot(dx, dz);
      const minClear = t.radius + 2.1;
      if (dist < minClear) {
        const inv = dist > 0.001 ? 1 / dist : 1;
        camPos.x = t.x + (dist > 0.001 ? dx * inv : 1) * minClear;
        camPos.z = t.z + (dist > 0.001 ? dz * inv : 0) * minClear;
      }
    }
  }
}
