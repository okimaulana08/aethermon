import * as Comlink from 'comlink';
import type { ElementType } from '../types/arena';
import type {
  AiStateName,
  AiTickInput,
  AiTickOutput,
  DamageCalcInput,
  DamageCalcOutput,
  TowerObstacle,
} from '../types/combat';

const OPTIMAL_MIN_DIST = 26;
const OPTIMAL_MAX_DIST = 38;
const BASE_FIRE_INTERVAL = 2.2;
const EVADE_DETECT_RADIUS = 12.0;

// Elemental advantage triangle: Fire -> Thunder -> Dark -> Fire
const ELEMENT_ADVANTAGE: Record<ElementType, ElementType> = {
  Fire: 'Thunder',
  Thunder: 'Dark',
  Dark: 'Fire',
};

class AerialAiBrain {
  private fireTimer = 1.6;
  private evadeActiveTimer = 0;
  private evadeCooldown = 0;
  private evadeDir: [number, number, number] = [1, 0, 0];
  private orbitSign = 1;
  private orbitFlipTimer = 6.0;
  private warpBannerTimer = 0;

  public reset(): void {
    this.fireTimer = 1.5;
    this.evadeActiveTimer = 0;
    this.evadeCooldown = 0;
    this.warpBannerTimer = 0;
    this.orbitSign = Math.random() < 0.5 ? 1 : -1;
    this.orbitFlipTimer = 5.0 + Math.random() * 4.0;
  }

  public tick(input: AiTickInput): AiTickOutput {
    const {
      dt,
      elapsed,
      enemyPos,
      enemyHpRatio,
      enemyStage,
      enemyHasWarped,
      isBossOrElite,
      playerPos,
      playerChargingUltimate,
      playerSynchroEnergy,
      incomingProjectiles,
      towers,
    } = input;

    this.evadeCooldown = Math.max(0, this.evadeCooldown - dt);
    this.warpBannerTimer = Math.max(0, this.warpBannerTimer - dt);
    this.orbitFlipTimer -= dt;
    if (this.orbitFlipTimer <= 0) {
      this.orbitSign *= -1;
      this.orbitFlipTimer = 5.5 + Math.random() * 4.5;
    }

    const fireInterval = enemyHasWarped ? BASE_FIRE_INTERVAL / 1.3 : BASE_FIRE_INTERVAL;
    this.fireTimer -= dt;

    // 1. STATE: DESPERATION_WARP (Blueprint Section 5: Boss/Elite < 40% HP in Rookie/Champion)
    const canWarp =
      isBossOrElite &&
      !enemyHasWarped &&
      enemyHpRatio > 0 &&
      enemyHpRatio < 0.4 &&
      (enemyStage === 'Rookie' || enemyStage === 'Champion');

    if (canWarp) {
      this.warpBannerTimer = 1.35;
      return {
        state: 'DESPERATION_WARP',
        desiredVel: [0, 3.5, 0],
        fireBolt: false,
        triggerEvadeDash: false,
        evadeDir: [0, 0, 0],
        triggerDesperationWarp: true,
      };
    }

    if (this.warpBannerTimer > 0) {
      return {
        state: 'DESPERATION_WARP',
        desiredVel: [0, 1.5, 0],
        fireBolt: false,
        triggerEvadeDash: false,
        evadeDir: [0, 0, 0],
        triggerDesperationWarp: false,
      };
    }

    // 2. STATE: EVADE_DASH (Reactive: projectile enters within 12 units -> 45% or 75% Boss evade)
    if (this.evadeActiveTimer > 0) {
      this.evadeActiveTimer = Math.max(0, this.evadeActiveTimer - dt);
      return {
        state: 'EVADE_DASH',
        desiredVel: [
          this.evadeDir[0] * 34,
          this.evadeDir[1] * 14,
          this.evadeDir[2] * 34,
        ],
        fireBolt: false,
        triggerEvadeDash: false,
        evadeDir: this.evadeDir,
        triggerDesperationWarp: false,
      };
    }

    if (this.evadeCooldown <= 0 && incomingProjectiles.length > 0) {
      for (const proj of incomingProjectiles) {
        const dx = enemyPos[0] - proj.x;
        const dy = enemyPos[1] - proj.y;
        const dz = enemyPos[2] - proj.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < EVADE_DETECT_RADIUS) {
          // Verify projectile is actually flying toward the enemy
          const approachDot = dx * proj.vx + dy * proj.vy + dz * proj.vz;
          if (approachDot > 0) {
            const chance = isBossOrElite || enemyHasWarped ? 0.75 : 0.45;
            this.evadeCooldown = 1.6;
            if (Math.random() < chance) {
              const horizLen = Math.hypot(proj.vx, proj.vz) || 1;
              const side = Math.random() < 0.5 ? 1 : -1;
              this.evadeDir = [
                (-proj.vz / horizLen) * side,
                enemyPos[1] < 14 ? 0.45 : -0.25,
                (proj.vx / horizLen) * side,
              ];
              this.evadeActiveTimer = 0.42;
              return {
                state: 'EVADE_DASH',
                desiredVel: [
                  this.evadeDir[0] * 34,
                  this.evadeDir[1] * 14,
                  this.evadeDir[2] * 34,
                ],
                fireBolt: false,
                triggerEvadeDash: true,
                evadeDir: this.evadeDir,
                triggerDesperationWarp: false,
              };
            }
            break;
          }
        }
      }
    }

    // 3. STATE: TAKE_COVER (Tactical: player charging Ultimate OR Synchro Gauge 100%)
    let state: AiStateName = 'ORBIT_ENGAGE';
    let targetX = enemyPos[0];
    let targetY = 12.5 + Math.sin(elapsed * 1.15) * 4.0;
    let targetZ = enemyPos[2];
    let moveSpeed = enemyHasWarped ? 21.0 : 16.5;

    if ((playerChargingUltimate || playerSynchroEnergy >= 100) && towers.length > 0) {
      const cover = this.findNearestCoverSpot(enemyPos, playerPos, towers);
      if (cover) {
        state = 'TAKE_COVER';
        targetX = cover[0];
        targetY = cover[1];
        targetZ = cover[2];
        moveSpeed = 23.5;
      }
    }

    // 4. STATE: ORBIT_ENGAGE (Default: orbit player at 26-38 units + obstacle avoidance)
    if (state === 'ORBIT_ENGAGE') {
      const rx = enemyPos[0] - playerPos[0];
      const rz = enemyPos[2] - playerPos[2];
      const horizDist = Math.hypot(rx, rz) || 1;
      const nx = rx / horizDist;
      const nz = rz / horizDist;

      // Tangent orbital motion + radial correction to stay within [26, 38]
      const tx = -nz * this.orbitSign;
      const tz = nx * this.orbitSign;
      let radialBias = 0;
      if (horizDist < OPTIMAL_MIN_DIST) radialBias = 1.0;
      else if (horizDist > OPTIMAL_MAX_DIST) radialBias = -1.0;

      targetX = enemyPos[0] + (tx * 0.88 + nx * radialBias * 0.72) * 14;
      targetZ = enemyPos[2] + (tz * 0.88 + nz * radialBias * 0.72) * 14;
      targetY = Math.max(7.5, Math.min(26.0, playerPos[1] + 2.5 + Math.sin(elapsed * 1.3) * 4.2));
    }

    // Compute steering velocity toward target point + tower avoidance repulsion
    let vx = targetX - enemyPos[0];
    let vy = targetY - enemyPos[1];
    let vz = targetZ - enemyPos[2];
    const len = Math.hypot(vx, vy, vz) || 1;
    vx = (vx / len) * moveSpeed;
    vy = (vy / len) * Math.min(moveSpeed * 0.65, 13.0);
    vz = (vz / len) * moveSpeed;

    // 3D Obstacle Avoidance Raycast / Repulsion around arena towers
    for (const tower of towers) {
      if (enemyPos[1] > tower.height + 3.0) continue;
      const ox = enemyPos[0] - tower.x;
      const oz = enemyPos[2] - tower.z;
      const d = Math.hypot(ox, oz) || 0.001;
      const safeR = tower.radius + 5.0;
      if (d < safeR) {
        const push = ((safeR - d) / safeR) * 26.0;
        vx += (ox / d) * push;
        vz += (oz / d) * push;
        vy += 4.5;
      }
    }

    // Soft aerial cage pull-in so AI never hugs the outer boundary
    const arenaR = Math.hypot(enemyPos[0], enemyPos[2]);
    if (arenaR > 62) {
      const pull = (arenaR - 62) * 2.2;
      vx -= (enemyPos[0] / arenaR) * pull;
      vz -= (enemyPos[2] / arenaR) * pull;
    }

    let fireBolt = false;
    if (this.fireTimer <= 0 && state !== 'TAKE_COVER') {
      fireBolt = true;
      this.fireTimer = fireInterval;
    }

    return {
      state,
      desiredVel: [vx, vy, vz],
      fireBolt,
      triggerEvadeDash: false,
      evadeDir: [0, 0, 0],
      triggerDesperationWarp: false,
    };
  }

  public calculateDamage(input: DamageCalcInput): DamageCalcOutput {
    let effMult = 1.0;
    let effectiveness: DamageCalcOutput['effectiveness'] = 'neutral';

    for (const defEl of input.defenderElements) {
      if (ELEMENT_ADVANTAGE[input.attackerElement] === defEl) {
        effMult *= 1.35;
        effectiveness = 'super';
      } else if (ELEMENT_ADVANTAGE[defEl] === input.attackerElement) {
        effMult *= 0.78;
        effectiveness = 'resist';
      }
    }

    const critical = Math.random() < 0.12;
    const critMult = critical ? 1.45 : 1.0;
    const smashMult = input.isWallSmash ? 1.25 : 1.0;
    const statRatio = input.attackerStat / Math.max(40, input.defenderDef * 0.75);
    const variance = 0.92 + Math.random() * 0.16;

    const raw = input.skillPower * statRatio * effMult * critMult * smashMult * variance * 0.85;
    return {
      damage: Math.max(18, Math.round(raw)),
      effectiveness,
      critical,
    };
  }

  private findNearestCoverSpot(
    enemyPos: [number, number, number],
    playerPos: [number, number, number],
    towers: TowerObstacle[],
  ): [number, number, number] | null {
    let bestSpot: [number, number, number] | null = null;
    let bestScore = Infinity;

    for (const t of towers) {
      const ptx = t.x - playerPos[0];
      const ptz = t.z - playerPos[2];
      const ptDist = Math.hypot(ptx, ptz) || 1;
      // Place cover point directly behind tower away from player
      const cx = t.x + (ptx / ptDist) * (t.radius + 5.2);
      const cz = t.z + (ptz / ptDist) * (t.radius + 5.2);
      if (Math.hypot(cx, cz) > 68) continue;

      const enemyDist = Math.hypot(cx - enemyPos[0], cz - enemyPos[2]);
      if (enemyDist < bestScore) {
        bestScore = enemyDist;
        bestSpot = [cx, Math.min(t.height * 0.6, 13.0), cz];
      }
    }
    return bestSpot;
  }
}

const brain = new AerialAiBrain();

export const aiWorkerApi = {
  tick: (input: AiTickInput) => brain.tick(input),
  calculateDamage: (input: DamageCalcInput) => brain.calculateDamage(input),
  reset: () => brain.reset(),
};

export type AiWorkerApi = typeof aiWorkerApi;

Comlink.expose(aiWorkerApi);
