import * as THREE from 'three/webgpu';
import * as Comlink from 'comlink';
import type {
  AiStateName,
  DamageCalcInput,
  DamageCalcOutput,
  IncomingProjectileInfo,
  TowerObstacle,
} from '../../types/combat';
import type { AiWorkerApi } from '../../workers/ai.worker';
import { ARENA_CONSTANTS } from '../biomes';
import type { MonsterEntity } from '../MonsterEntity';
import { getTerrainSurfaceY } from '../terrainField';
import { resolveEntitySolidCollisions } from './arenaTowers';

const AI_TICK_INTERVAL = 0.05; // 20 Hz AI Web Worker cadence

export interface EnemyAiCallbacks {
  onFireBolt: () => void;
  onEvadeDash: (pos: THREE.Vector3) => void;
  onDesperationWarp: () => void;
  onCheckWallSmash: (pos: THREE.Vector3, knockback: THREE.Vector3) => void;
}

/**
 * Main-thread Comlink bridge to `ai.worker.ts` (20 Hz 3D Aerial Enemy AI + off-thread damage math).
 */
export class EnemyAiController {
  public readonly velocity = new THREE.Vector3();
  public readonly knockback = new THREE.Vector3();
  public state: AiStateName = 'ORBIT_ENGAGE';
  public workerReady = false;

  private readonly worker: Worker;
  private readonly proxy: Comlink.Remote<AiWorkerApi>;
  private readonly desiredVel = new THREE.Vector3();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private tickAccum = 0;
  private busy = false;
  private disposed = false;

  constructor() {
    this.worker = new Worker(new URL('../../workers/ai.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.proxy = Comlink.wrap<AiWorkerApi>(this.worker);
    void this.proxy.reset().then(() => {
      if (!this.disposed) this.workerReady = true;
    });
  }

  public reset(): void {
    this.state = 'ORBIT_ENGAGE';
    this.velocity.set(0, 0, 0);
    this.desiredVel.set(0, 0, 0);
    this.knockback.set(0, 0, 0);
    this.tickAccum = 0;
    void this.proxy.reset();
  }

  public async calculateDamage(input: DamageCalcInput): Promise<DamageCalcOutput> {
    return this.proxy.calculateDamage(input);
  }

  public step(
    dt: number,
    elapsed: number,
    enemy: MonsterEntity,
    playerPos: THREE.Vector3,
    hpRatio: number,
    hasWarped: boolean,
    playerChargingUltimate: boolean,
    playerSynchroEnergy: number,
    speedMultiplier: number,
    incomingProjectiles: IncomingProjectileInfo[],
    towers: TowerObstacle[],
    callbacks: EnemyAiCallbacks,
    combatEngaged = true,
    solidObstacles: readonly TowerObstacle[] = towers,
  ): void {
    if (this.disposed) return;

    const enemyPos = enemy.root.position;
    if (!combatEngaged) {
      // Heroic hovering standby poise (no awkward pacing/walking before duel starts!)
      this.velocity.multiplyScalar(Math.exp(-6.0 * dt));
      enemyPos.y += (14.5 + Math.sin(elapsed * 1.9) * 0.55 - enemyPos.y) * Math.min(1, dt * 3.0);
      enemy.root.lookAt(playerPos.x, enemyPos.y, playerPos.z);
      enemy.update(dt, elapsed, {
        speed: 0,
        forwardSpeed: 0,
        strafeSpeed: 0,
        verticalSpeed: Math.cos(elapsed * 1.9) * 1.0,
        dashing: false,
      });
      return;
    }

    this.tickAccum += dt;

    if (this.tickAccum >= AI_TICK_INTERVAL && !this.busy) {
      const stepDt = this.tickAccum;
      this.tickAccum = 0;
      this.busy = true;

      void this.proxy
        .tick({
          dt: stepDt,
          elapsed,
          enemyPos: [enemyPos.x, enemyPos.y, enemyPos.z],
          enemyVel: [this.velocity.x, this.velocity.y, this.velocity.z],
          enemyHpRatio: hpRatio,
          enemyStage: enemy.species.stage,
          enemyHasWarped: hasWarped,
          isBossOrElite: true,
          playerPos: [playerPos.x, playerPos.y, playerPos.z],
          playerChargingUltimate,
          playerSynchroEnergy,
          incomingProjectiles,
          towers,
        })
        .then((out) => {
          if (this.disposed) return;
          this.state = out.state;
          this.desiredVel.set(...out.desiredVel);

          if (out.triggerDesperationWarp && !hasWarped) {
            callbacks.onDesperationWarp();
          } else if (out.triggerEvadeDash) {
            callbacks.onEvadeDash(enemyPos);
          } else if (out.fireBolt) {
            callbacks.onFireBolt();
          }
        })
        .finally(() => {
          this.busy = false;
        });
    }

    const damp = 1 - Math.exp(-5.5 * dt);
    this.velocity.x += (this.desiredVel.x * speedMultiplier - this.velocity.x) * damp;
    this.velocity.y += (this.desiredVel.y * speedMultiplier - this.velocity.y) * damp;
    this.velocity.z += (this.desiredVel.z * speedMultiplier - this.velocity.z) * damp;

    enemyPos.addScaledVector(this.velocity, dt);

    if (this.knockback.lengthSq() > 0.25) {
      enemyPos.addScaledVector(this.knockback, dt);
      callbacks.onCheckWallSmash(enemyPos, this.knockback);
      this.knockback.multiplyScalar(Math.exp(-2.4 * dt));
    }

    const minEnemyY = Math.max(ARENA_CONSTANTS.MIN_ALTITUDE + 1.0, getTerrainSurfaceY(enemyPos.x, enemyPos.z) + 3.2);
    enemyPos.y = Math.max(
      minEnemyY,
      Math.min(ARENA_CONSTANTS.MAX_ALTITUDE - 4.0, enemyPos.y),
    );
    const r = Math.hypot(enemyPos.x, enemyPos.z);
    if (r > ARENA_CONSTANTS.CAGE_RADIUS - 1.5) {
      const s = (ARENA_CONSTANTS.CAGE_RADIUS - 1.5) / r;
      enemyPos.x *= s;
      enemyPos.z *= s;
    }
    const enemyHalfH = Math.max(1.5, enemy.species.targetHeight * 0.48);
    resolveEntitySolidCollisions(
      enemyPos,
      this.velocity,
      Math.max(1.6, enemy.species.targetHeight * 0.34),
      enemyHalfH,
      solidObstacles,
      playerPos,
      1.8,
    );

    enemy.root.lookAt(playerPos.x, enemyPos.y, playerPos.z);
    // Decompose enemy velocity into its true character-local forward & strafe axes for natural flight banking
    this.tmpFwd.set(playerPos.x - enemyPos.x, 0, playerPos.z - enemyPos.z);
    if (this.tmpFwd.lengthSq() > 0.001) this.tmpFwd.normalize();
    else this.tmpFwd.set(0, 0, 1);
    this.tmpRight.crossVectors(this.tmpFwd, this.tmpUp).normalize();
    const forwardSpeed = this.velocity.x * this.tmpFwd.x + this.velocity.z * this.tmpFwd.z;
    const strafeSpeed = this.velocity.x * this.tmpRight.x + this.velocity.z * this.tmpRight.z;
    const spd = this.velocity.length();
    enemy.update(dt, elapsed, {
      speed: spd,
      forwardSpeed,
      strafeSpeed,
      verticalSpeed: this.velocity.y,
      dashing: this.state === 'EVADE_DASH',
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.worker.terminate();
  }
}
