import * as THREE from 'three/webgpu';
import type { SectorId } from '../../types/arena';
import type { TowerObstacle } from '../../types/combat';

/**
 * Spatial fortress/cottage bounds matching `voxelStructures.ts` for each Sector.
 * Shared by `ai.worker.ts` (3D obstacle avoidance & TAKE_COVER), `CombatEngine.ts` (Wall-Smash),
 * and `FlightCameraController.ts` (solid monster + camera collision resolution).
 */
export function getSectorTowerObstacles(sectorId: SectorId): TowerObstacle[] {
  if (sectorId === 'SEC_02') {
    return [
      { x: -25, z: -20, radius: 5.8, height: 18.2 },
      { x: 25, z: -20, radius: 5.8, height: 18.2 },
      { x: -25, z: 14, radius: 5.8, height: 18.2 },
      { x: 25, z: 14, radius: 5.8, height: 18.2 },
      { x: -9.5, z: -20, radius: 2.0, height: 9.2 },
      { x: 9.5, z: -20, radius: 2.0, height: 9.2 },
    ];
  }

  if (sectorId === 'SEC_03') {
    return [
      { x: -25, z: -22, radius: 5.8, height: 19.2 },
      { x: 25, z: -22, radius: 5.8, height: 19.2 },
      { x: -25, z: 16, radius: 5.8, height: 19.2 },
      { x: 25, z: 16, radius: 5.8, height: 19.2 },
      { x: -9.5, z: -22, radius: 2.0, height: 12.0 },
      { x: 9.5, z: -22, radius: 2.0, height: 12.0 },
    ];
  }

  // SEC_01 Aether Sanctuary: 2 North Castle Keeps + 2 South Cottages + Torii Gate Pillars + Viaduct Piers
  return [
    { x: -24, z: -21, radius: 5.8, height: 18.2 },
    { x: 24, z: -21, radius: 5.8, height: 18.2 },
    { x: -23, z: 11, radius: 5.0, height: 8.6 },
    { x: 23, z: 11, radius: 5.0, height: 8.6 },
    { x: -9.4, z: -9, radius: 1.65, height: 14.6 },
    { x: 9.4, z: -9, radius: 1.65, height: 14.6 },
    { x: -9.0, z: -21, radius: 2.0, height: 8.6 },
    { x: 9.0, z: -21, radius: 2.0, height: 8.6 },
    // West Meadow Storybook Windmill landmark
    { x: -48, z: -28, radius: 4.6, height: 18.5 },
  ];
}

/**
 * Real 3D solid-body sliding collision against buildings, SkyOak trees, rooftops, and opponent monster.
 * Prevents clipping through walls/trunks while allowing clean rooftop landings and smooth wall sliding.
 */
export function resolveEntitySolidCollisions(
  pos: THREE.Vector3,
  vel: THREE.Vector3,
  entityRadius: number,
  entityHalfHeight: number,
  obstacles: readonly TowerObstacle[],
  otherPos?: THREE.Vector3,
  otherRadius = 0,
): boolean {
  let collided = false;
  for (const obs of obstacles) {
    const dx = pos.x - obs.x;
    const dz = pos.z - obs.z;
    const dist = Math.hypot(dx, dz);
    const minClear = obs.radius + entityRadius;
    if (dist >= minClear) continue;

    const footY = pos.y - entityHalfHeight;
    if (footY >= obs.height - 0.95) {
      // Skimming/landing cleanly on top of castle/cottage roof or tree crown
      const roofY = obs.height + entityHalfHeight;
      if (pos.y < roofY) {
        pos.y = roofY;
        if (vel.y < 0) vel.y = 0;
        collided = true;
      }
      continue;
    }

    // Solid lateral push-out + smooth sliding velocity projection
    const inv = dist > 0.001 ? 1 / dist : 1;
    const nx = dist > 0.001 ? dx * inv : 1;
    const nz = dist > 0.001 ? dz * inv : 0;
    pos.x = obs.x + nx * minClear;
    pos.z = obs.z + nz * minClear;
    const inward = vel.x * nx + vel.z * nz;
    if (inward < 0) {
      vel.x -= inward * nx;
      vel.z -= inward * nz;
    }
    collided = true;
  }

  // Monster-vs-Monster 3D sphere separation so fighters never merge inside each other
  if (otherPos && otherRadius > 0) {
    const dx = pos.x - otherPos.x;
    const dy = pos.y - otherPos.y;
    const dz = pos.z - otherPos.z;
    const dist = Math.hypot(dx, dy, dz);
    const minSep = entityRadius + otherRadius;
    if (dist < minSep) {
      const inv = dist > 0.001 ? 1 / dist : 1;
      const nx = dist > 0.001 ? dx * inv : 0;
      const ny = dist > 0.001 ? dy * inv : 0;
      const nz = dist > 0.001 ? dz * inv : 1;
      pos.x = otherPos.x + nx * minSep;
      pos.y = Math.max(2.9, otherPos.y + ny * minSep);
      pos.z = otherPos.z + nz * minSep;
      const inward = vel.x * nx + vel.y * ny + vel.z * nz;
      if (inward < 0) {
        vel.x -= inward * nx;
        vel.y -= inward * ny;
        vel.z -= inward * nz;
      }
      collided = true;
    }
  }
  return collided;
}

/** Finds nearest building intersection distance along a horizontal-aware ray for Beam / Cleave impacts. */
export function findRayImpactDistance(
  originX: number,
  originZ: number,
  dirX: number,
  dirZ: number,
  maxDist: number,
  towers: readonly TowerObstacle[],
): number {
  let best = maxDist;
  for (const t of towers) {
    const toTx = t.x - originX;
    const toTz = t.z - originZ;
    const proj = toTx * dirX + toTz * dirZ;
    if (proj > 5 && proj < best) {
      const perp = Math.hypot(toTx - dirX * proj, toTz - dirZ * proj);
      if (perp < t.radius + 1.8) best = Math.max(8, proj - t.radius * 0.6);
    }
  }
  return best;
}
