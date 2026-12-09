import * as THREE from 'three/webgpu';
import { getMonsterSpecies } from '../data/monsters.db';
import { getHotbarForSpecies, getSkillById } from '../data/skills.db';
import type { ElementType, SectorId } from '../types/arena';
import type { CombatCallout, CombatSnapshot, SkillDefinition, StatusEffectKind, TowerObstacle } from '../types/combat';
import type { MonsterSpecies } from '../types/monster';
import type { IPhysicsWorld } from '../types/physics';
import { ARENA_CONSTANTS } from './biomes';
import { getSectorTowerObstacles } from './combat/arenaTowers';
import type { SustainedHitEvent } from './combat/combatSustainedVfx';
import { CombatVfxManager } from './combat/combatVfx';
import { EnemyAiController } from './combat/EnemyAiController';
import type { EnvironmentBuilder } from './EnvironmentBuilder';
import type { MonsterEntity } from './MonsterEntity';
import type { SpatialAudio } from './SpatialAudio';
import type { SpellLightingRig } from './vfx/SpellLightingRig';
import type { VfxParticleEngine } from './vfx/VfxParticleEngine';

const HIT_STOP_SEC = 0.045; // Blueprint Section 8: 45ms Hit-Stop

interface StatusTimer {
  kind: StatusEffectKind;
  remaining: number;
  tickAccum: number;
}

export interface CombatContext {
  player: MonsterEntity;
  enemy: MonsterEntity;
  physics: () => IPhysicsWorld | null;
  environment: EnvironmentBuilder;
  audio: SpatialAudio;
  particles: VfxParticleEngine;
  spellLights: SpellLightingRig;
  onShockRing: (origin: THREE.Vector3, element: ElementType) => void;
  onPlayerLunge: (impulse: THREE.Vector3) => void;
  onAtmosphere?: (element: ElementType, intensity: number, holdSec: number) => void;
  onSkyFlash?: (strength: number) => void;
}

export class CombatEngine {
  public readonly root = new THREE.Group();

  private readonly ctx: CombatContext;
  private readonly ai = new EnemyAiController();
  private readonly vfx: CombatVfxManager;
  private readonly cooldowns = new Map<string, number>();
  private readonly callouts: CombatCallout[] = [];
  private readonly playerKnockback = new THREE.Vector3();

  private towers: TowerObstacle[] = getSectorTowerObstacles('SEC_01');
  private phase: CombatSnapshot['phase'] = 'active';
  private combatEngaged = false;
  private playerHp = 1200;
  private playerMaxHp = 1200;
  private enemyHp = 1400;
  private enemyMaxHp = 1400;
  private playerStatus: StatusTimer | null = null;
  private enemyStatus: StatusTimer | null = null;
  private enemyWarped = false;
  private hitStopRemaining = 0;
  private cameraShake = 0;
  private hitStopCount = 0;
  private wallSmashCount = 0;
  private calloutSeq = 1;
  private trainingMode = false;
  private trainingDummyPassive = true;
  private enemyHitIdleSec = 0;
  private playerHitIdleSec = 0;
  private lastHitDamage = 0;
  private comboDamage = 0;
  private disposed = false;

  constructor(ctx: CombatContext) {
    this.ctx = ctx;
    this.root.name = 'CombatEngineRoot';
    this.vfx = new CombatVfxManager(this.root, ctx.particles, ctx.spellLights, ctx.onAtmosphere, ctx.onSkyFlash);
    this.syncStatsFromMonsters(true);
  }

  public setSector(sectorId: SectorId): void {
    this.towers = getSectorTowerObstacles(sectorId);
  }

  public setTrainingMode(enabled: boolean): void {
    this.trainingMode = enabled;
    if (enabled) {
      this.phase = 'active';
      this.playerHp = this.playerMaxHp; this.enemyHp = this.enemyMaxHp;
      this.cooldowns.clear();
      this.lastHitDamage = 0; this.comboDamage = 0; this.enemyHitIdleSec = 0; this.playerHitIdleSec = 0;
      this.pushCallout('TRAINING MODE ON — UNLIMITED HP & FAST CD!', 'warp');
    } else this.pushCallout('TRAINING MODE OFF — REAL DUEL', 'status');
  }

  public setTrainingDummyPassive(passive: boolean): void {
    this.trainingDummyPassive = passive;
    if (this.trainingMode) this.pushCallout(passive ? 'TRAINING ENEMY: PASSIVE DUMMY' : 'TRAINING ENEMY: AI ACTIVE', 'evade');
  }

  public resetDuel(sectorId?: SectorId, enemySpeciesId = 'MON_013A', enemyHpMult = 1.0, playerHpOverride?: number, encounterLabel?: string): void {
    if (sectorId) this.towers = getSectorTowerObstacles(sectorId);
    this.vfx.clearAll(); this.ctx.particles.clearAll(); this.cooldowns.clear(); this.callouts.length = 0;
    this.playerStatus = null; this.enemyStatus = null; this.enemyWarped = false;
    this.playerKnockback.set(0, 0, 0);
    this.phase = 'active'; this.combatEngaged = false; this.hitStopRemaining = 0; this.cameraShake = 0;
    void this.ctx.enemy.loadSpecies(getMonsterSpecies(enemySpeciesId));
    this.ctx.enemy.root.position.set(0, 14.5, -22);
    this.syncStatsFromMonsters(true, enemyHpMult, playerHpOverride);
    this.ai.reset();
    this.pushCallout(encounterLabel ? encounterLabel.toUpperCase() : 'AERIAL DUEL START!', 'warp');
  }

  public syncStatsFromMonsters(refillHp = false, enemyHpMult = 1.0, playerHpOverride?: number): void {
    const pHp = Math.max(850, Math.round(playerHpOverride ?? this.ctx.player.species.baseStats.hp * 2));
    const eHp = Math.max(900, Math.round(this.ctx.enemy.species.baseStats.hp * 2 * enemyHpMult));
    const ratioP = this.playerMaxHp > 0 ? this.playerHp / this.playerMaxHp : 1;
    const ratioE = this.enemyMaxHp > 0 ? this.enemyHp / this.enemyMaxHp : 1;
    this.playerMaxHp = pHp;
    this.enemyMaxHp = eHp;
    this.playerHp = refillHp ? pHp : Math.min(pHp, Math.round(pHp * ratioP));
    this.enemyHp = refillHp ? eHp : Math.min(eHp, Math.round(eHp * ratioE));
  }

  public onPlayerWarpEvolve(nextSpecies: MonsterSpecies): void {
    const ratioP = this.playerHp / Math.max(1, this.playerMaxHp);
    this.playerMaxHp = Math.max(850, nextSpecies.baseStats.hp * 2);
    this.playerHp = Math.min(this.playerMaxHp, Math.round(this.playerMaxHp * (ratioP + 0.25)));
    this.triggerHitStop(0.65);
    this.pushCallout(`WARP EVOLVE → ${nextSpecies.name.toUpperCase()}!`, 'warp');
  }

  public beginPlayerSkillSlot(slot: number, isHold = true): boolean {
    if (this.phase !== 'active' || this.disposed) return false;
    const entry = getHotbarForSpecies(this.ctx.player.species)[slot];
    if (!entry) return false;
    if (!entry.unlocked) {
      this.pushCallout(`EVOLVE TO ${entry.requiredStage.toUpperCase()} TO UNLOCK!`, 'status');
      return false;
    }
    return this.castPlayerSkill(entry.skill.id, isHold, slot);
  }

  public releasePlayerSkillCharge(): void {
    this.vfx.releaseHoldCharge('player');
  }

  public castPlayerSkill(skillId: string, isHold = false, slot: number | null = null): boolean {
    if (this.phase !== 'active' || this.disposed) return false;
    const skill = getSkillById(skillId);
    if ((this.cooldowns.get(skill.id) ?? 0) > 0) return false;
    if (this.vfx.charges.some((c) => c.owner === 'player')) return false;

    if (!this.combatEngaged) {
      this.combatEngaged = true;
      this.pushCallout(this.trainingMode ? 'TRAINING SANDBOX ACTIVE!' : 'AERIAL DUEL ENGAGED!', 'warp');
    }
    this.cooldowns.set(skill.id, this.trainingMode ? Math.min(0.5, skill.cooldownSec) : skill.cooldownSec);
    this.beginCharge('player', skill, isHold, slot);
    return true;
  }

  public step(rawDt: number, elapsed: number, playerSynchroEnergy: number, playerCameraDir?: THREE.Vector3, lockOnEnabled = false, cameraPos?: THREE.Vector3): { simDt: number; shakeIntensity: number } {
    if (this.disposed) return { simDt: rawDt, shakeIntensity: 0 };

    if (this.hitStopRemaining > 0) {
      this.hitStopRemaining = Math.max(0, this.hitStopRemaining - rawDt);
      this.cameraShake = Math.max(0, this.cameraShake - rawDt * 2.4);
      return { simDt: 0, shakeIntensity: this.cameraShake };
    }

    const dt = rawDt;
    this.cameraShake = Math.max(0, this.cameraShake - dt * 3.8);

    for (const [id, cd] of this.cooldowns) {
      if (cd <= dt) this.cooldowns.delete(id);
      else this.cooldowns.set(id, cd - dt);
    }

    this.stepStatuses(dt);
    this.vfx.stepCharges(dt, this.ctx.player, this.ctx.enemy, (owner, skill, origin, aimDir, chargeRatio) => {
      this.releaseSkill(owner, skill, origin, aimDir, chargeRatio);
    }, playerCameraDir, lockOnEnabled, cameraPos);
    this.vfx.stepProjectiles(dt, this.ctx.player, this.ctx.enemy, this.towers, (p, hitMonster) => {
      const rad = p.skill.forceRadius * (1 + p.chargeRatio * (p.isVolley ? 0.35 : 0.9));
      const str = p.skill.forceStrength * (1 + p.chargeRatio * 1.0);
      this.ctx.physics()?.applyForceField({
        type: p.skill.forceType, origin: [p.pos.x, p.pos.y, p.pos.z],
        radius: rad, strength: str, element: p.skill.element,
      });
      const felled = this.ctx.environment.triggerShockwave(p.pos, p.skill.element, rad + (p.isVolley ? 3 : 10), p.scaleMult, (tp) => {
        this.ctx.particles.emitDemolitionDust(tp, p.skill.element, 8);
      });
      if (felled > 0) this.pushCallout(`TREES SHATTERED x${felled}!`, 'smash');
      if (!p.isVolley) this.ctx.onShockRing(p.pos, p.skill.element);
      this.ctx.audio.playShockwave(p.pos, p.skill.element);
      if (hitMonster) void this.applyMonsterHit(p.owner, p.skill, p.vel.clone().normalize(), p.pos, p.isVolley ? 0.45 + p.chargeRatio * 0.2 : 1 + p.chargeRatio);
    }, (ev) => this.handleSustainedHit(ev), cameraPos);

    if (this.phase === 'active') {
      if (this.trainingMode) {
        this.enemyHitIdleSec += dt; this.playerHitIdleSec += dt;
        if (this.enemyHitIdleSec >= 2.0 && this.enemyHp < this.enemyMaxHp) this.enemyHp = Math.min(this.enemyMaxHp, this.enemyHp + this.enemyMaxHp * dt * 1.45);
        if (this.enemyHitIdleSec >= 3.8 && this.comboDamage > 0) this.comboDamage = 0;
        if (this.playerHitIdleSec >= 2.0 && this.playerHp < this.playerMaxHp) this.playerHp = Math.min(this.playerMaxHp, this.playerHp + this.playerMaxHp * dt * 1.45);
      }

      const playerChargingUltimate = this.vfx.charges.some((c) => c.owner === 'player' && Boolean(c.skill.isUltimate));
      const speedMult = this.enemyStatus?.kind === 'Shock' || this.enemyStatus?.kind === 'VoidSlow' ? 0.6 : 1.0;
      const solidObstacles = [...this.towers, ...this.ctx.environment.getTreeObstacles()];
      const enemyEngaged = this.combatEngaged && !(this.trainingMode && this.trainingDummyPassive);

      this.ai.step(
        dt, elapsed, this.ctx.enemy, this.ctx.player.root.position,
        this.enemyHp / Math.max(1, this.enemyMaxHp), this.enemyWarped,
        playerChargingUltimate, playerSynchroEnergy, speedMult,
        this.vfx.getPlayerIncomingProjectiles(), this.towers,
        {
          onFireBolt: () => {
            if (!enemyEngaged) return;
            if (this.vfx.charges.every((c) => c.owner !== 'enemy')) {
              this.beginCharge('enemy', { ...getSkillById('SKL_001'), element: this.ctx.enemy.species.elements[0] });
            }
          },
          onEvadeDash: (pos) => { if (!enemyEngaged) return; this.ctx.audio.playDash(pos); this.pushCallout('AI EVADE DASH!', 'evade'); },
          onDesperationWarp: () => { if (!this.trainingMode) this.executeEnemyDesperationWarp(); },
          onCheckWallSmash: (pos, kb) => this.checkWallSmash('enemy', pos, kb),
        },
        enemyEngaged,
        solidObstacles,
      );
    }

    if (this.playerKnockback.lengthSq() > 0.25) {
      this.ctx.player.root.position.addScaledVector(this.playerKnockback, dt);
      this.checkWallSmash('player', this.ctx.player.root.position, this.playerKnockback);
      this.playerKnockback.multiplyScalar(Math.exp(-3.4 * dt));
    }

    return { simDt: dt, shakeIntensity: this.cameraShake };
  }

  public getSnapshot(): CombatSnapshot {
    const cdObj: Record<string, number> = {};
    for (const [k, v] of this.cooldowns) cdObj[k] = Number(v.toFixed(1));
    const ch = this.vfx.getPlayerChargeInfo();
    return {
      phase: this.phase, combatEngaged: this.combatEngaged,
      playerHp: Math.max(0, Math.round(this.playerHp)), playerMaxHp: this.playerMaxHp,
      enemyHp: Math.max(0, Math.round(this.enemyHp)), enemyMaxHp: this.enemyMaxHp,
      playerStatus: this.playerStatus?.kind ?? null, enemyStatus: this.enemyStatus?.kind ?? null,
      enemyAiState: this.ai.state, enemyWarped: this.enemyWarped, workerReady: this.ai.workerReady,
      hitStopCount: this.hitStopCount, wallSmashCount: this.wallSmashCount,
      activeMagicCircles: this.vfx.charges.length, activeProjectiles: this.vfx.projectiles.length,
      chargeSlot: ch.slot, chargeSkillName: ch.skillName, chargeRatio: ch.ratio, chargeElement: ch.element,
      trainingMode: this.trainingMode, trainingDummyPassive: this.trainingDummyPassive,
      lastHitDamage: this.lastHitDamage, comboDamage: this.comboDamage,
      cooldowns: cdObj, recentCallouts: this.callouts.slice(-3),
    };
  }

  public dispose(): void { this.disposed = true; this.vfx.dispose(); this.ai.dispose(); this.root.clear(); }

  private beginCharge(owner: 'player' | 'enemy', skill: SkillDefinition, isHold = false, slot: number | null = null): void {
    const caster = owner === 'player' ? this.ctx.player : this.ctx.enemy;
    caster.playAction(skill.isUltimate ? 'ultimate' : 'attack');
    this.vfx.startMagicCharge(owner, skill, isHold, slot);
  }

  private releaseSkill(owner: 'player' | 'enemy', skill: SkillDefinition, origin: THREE.Vector3, aimDir: THREE.Vector3, chargeRatio = 0): void {
    const scaleMult = Math.min(3.6, skill.vfxScale * (0.9 + chargeRatio * 1.15));
    const caster = owner === 'player' ? this.ctx.player : this.ctx.enemy;
    const target = owner === 'player' ? this.ctx.enemy : this.ctx.player;
    const slowMult = owner === 'enemy' && this.enemyStatus?.kind === 'VoidSlow' ? 0.45 : 1.0;

    if (owner === 'player' && chargeRatio >= 0.88) this.pushCallout(`OVERCHARGE ${skill.shortLabel.toUpperCase()}!`, 'warp');

    if (skill.delivery === 'orb') {
      this.vfx.spawnOrbProjectile(owner, skill, origin, aimDir, skill.projectileSpeed * slowMult, chargeRatio);
      this.ctx.audio.playDash(origin);
    } else if (skill.delivery === 'volley') {
      this.vfx.spawnVolleyBarrage(owner, skill, aimDir, skill.projectileSpeed * slowMult, chargeRatio);
      this.ctx.audio.playDash(origin);
    } else if (skill.delivery === 'laser') {
      this.vfx.spawnSustainedLaser(owner, skill, origin, aimDir, chargeRatio, scaleMult);
      this.ctx.audio.playShockwave(origin, skill.element);
      this.cameraShake = Math.max(this.cameraShake, 0.45 + chargeRatio * 0.4);
    } else if (skill.delivery === 'tornado') {
      this.vfx.spawnTornado(owner, skill, target.root.position, chargeRatio, scaleMult);
      this.ctx.audio.playVortexPulse(target.root.position, false);
    } else if (skill.delivery === 'pillar') {
      this.vfx.spawnSkyPillars(owner, skill, target.root.position, chargeRatio, scaleMult);
      this.ctx.audio.playShockwave(target.root.position, skill.element);
    } else if (skill.delivery === 'cataclysm') {
      this.vfx.spawnCataclysm(owner, skill, caster.root.position, target.root.position, chargeRatio, scaleMult);
      this.ctx.audio.playWarpEvolution(caster.root.position);
      this.cameraShake = Math.max(this.cameraShake, 0.65);
    } else if (skill.delivery === 'overhead') {
      this.vfx.spawnOverheadFinisher(owner, skill, caster.root.position, caster.species.targetHeight, target.root.position, chargeRatio, scaleMult);
      this.ctx.audio.playVortexPulse(caster.root.position, true);
      if (owner === 'player') this.ctx.onPlayerLunge(aimDir.clone().multiplyScalar(-8));
    }
  }

  private handleSustainedHit(ev: SustainedHitEvent): void {
    this.ctx.physics()?.applyForceField({
      type: ev.skill.forceType, origin: [ev.pos.x, ev.pos.y, ev.pos.z], direction: [ev.dir.x, ev.dir.y, ev.dir.z],
      radius: ev.radius, strength: ev.skill.forceStrength * (ev.isCataclysm ? 1.55 : 0.85),
      lift: ev.skill.lift, spin: ev.skill.spin, duration: ev.skill.delivery === 'tornado' ? 0.6 : undefined, element: ev.skill.element,
    });
    const felled = this.ctx.environment.triggerShockwave(ev.pos, ev.skill.element, Math.max(14, ev.radius + 6), ev.scaleMult, (tp) => {
      this.ctx.particles.emitDemolitionDust(tp, ev.skill.element, 10);
    });
    if (felled > 0) this.pushCallout(`TREES SHATTERED x${felled}!`, 'smash');
    if (ev.isCataclysm) {
      this.ctx.onShockRing(ev.pos, ev.skill.element);
      this.ctx.audio.playShockwave(ev.pos, ev.skill.element);
      this.triggerHitStop(1.25);
    }
    if (ev.hitMonster) void this.applyMonsterHit(ev.owner, ev.skill, ev.dir, ev.pos, ev.damageMult);
  }

  private async applyMonsterHit(
    attackerSide: 'player' | 'enemy', skill: SkillDefinition, hitDir: THREE.Vector3, impactPos: THREE.Vector3, damageMult = 1.0,
  ): Promise<void> {
    if (this.phase !== 'active' || this.disposed) return;
    const attacker = attackerSide === 'player' ? this.ctx.player : this.ctx.enemy;
    const defender = attackerSide === 'player' ? this.ctx.enemy : this.ctx.player;
    const calc = await this.ai.calculateDamage({
      skillPower: Math.round(skill.power * damageMult),
      attackerStat: Math.max(attacker.species.baseStats.atk, attacker.species.baseStats.int),
      defenderDef: defender.species.baseStats.def, attackerElement: skill.element, defenderElements: defender.species.elements,
    });
    if (this.disposed || this.phase !== 'active') return;

    defender.playAction('hit');
    const minHp = this.trainingMode ? 1 : 0;
    if (attackerSide === 'player') {
      this.enemyHitIdleSec = 0; this.lastHitDamage = calc.damage; this.comboDamage += calc.damage;
      this.enemyHp = Math.max(minHp, this.enemyHp - calc.damage);
      this.ai.knockback.addScaledVector(hitDir, skill.knockback * Math.min(1.2, Math.max(0.35, damageMult)));
      this.ai.knockback.y += 4.2;
      if (skill.statusEffect) this.enemyStatus = { kind: skill.statusEffect, remaining: 4.0, tickAccum: 0 };
      this.pushCallout(calc.critical ? `CRIT -${calc.damage}!` : `-${calc.damage}`, 'damage');
      if (skill.isUltimate || calc.critical) this.triggerHitStop(0.65);
      if (!this.trainingMode && this.enemyHp <= 0) {
        this.phase = 'victory'; this.pushCallout('VICTORY! SECTOR TARGET CLEARED', 'warp'); this.ctx.audio.playWarpEvolution(impactPos);
      }
    } else {
      this.playerHitIdleSec = 0;
      this.playerHp = Math.max(minHp, this.playerHp - calc.damage);
      this.playerKnockback.addScaledVector(hitDir, skill.knockback * 0.65);
      if (skill.statusEffect) this.playerStatus = { kind: skill.statusEffect, remaining: 3.5, tickAccum: 0 };
      this.pushCallout(`HIT -${calc.damage}`, 'status');
      if (!this.trainingMode && this.playerHp <= 0) { this.phase = 'defeat'; this.pushCallout('DEFEATED — REMATCH READY!', 'status'); }
    }
  }

  private executeEnemyDesperationWarp(): void {
    this.enemyWarped = true;
    const nextBoss = getMonsterSpecies('MON_014');
    const ratioE = this.enemyHp / Math.max(1, this.enemyMaxHp);
    this.ctx.enemy.warpEvolveTo(nextBoss);
    this.enemyMaxHp = Math.max(1150, nextBoss.baseStats.hp * 2);
    this.enemyHp = Math.min(this.enemyMaxHp, Math.round(this.enemyMaxHp * (ratioE + 0.18)));
    const pos = this.ctx.enemy.root.position;
    this.ctx.physics()?.applyForceField({ type: 'RadialImpulse', origin: [pos.x, pos.y, pos.z], radius: 22, strength: 52, element: 'Thunder' });
    this.ctx.environment.triggerShockwave(pos, 'Thunder', 32, 1.5);
    this.ctx.onShockRing(pos, 'Thunder');
    this.ctx.audio.playWarpEvolution(pos);
    this.triggerHitStop(0.95);
    this.pushCallout('BOSS DESPERATION WARP → THUNDERGARM!', 'warp');
  }

  private checkWallSmash(victim: 'player' | 'enemy', pos: THREE.Vector3, knockback: THREE.Vector3): void {
    const speed = knockback.length();
    if (speed < 12) return;
    const hitBarrier = Math.hypot(pos.x, pos.z) >= ARENA_CONSTANTS.CAGE_RADIUS - 3.2;
    const hitGround = pos.y <= ARENA_CONSTANTS.MIN_ALTITUDE + 0.8 && knockback.y < -2.5;
    const hitTower = this.towers.some((t) => pos.y < t.height + 2.0 && Math.hypot(pos.x - t.x, pos.z - t.z) < t.radius + 3.2);
    if (!hitBarrier && !hitGround && !hitTower) return;
    knockback.multiplyScalar(-0.22);
    this.wallSmashCount++;
    this.triggerHitStop(1.0);
    const elem: ElementType = victim === 'enemy' ? this.ctx.player.species.elements[0] : 'Thunder';
    this.ctx.physics()?.applyForceField({ type: 'RadialImpulse', origin: [pos.x, pos.y, pos.z], radius: 15, strength: 46, element: elem });
    this.ctx.environment.triggerShockwave(pos, elem, 28, 1.4);
    this.ctx.onShockRing(pos, elem);
    this.ctx.audio.playShockwave(pos, elem);
    const bonus = Math.round(speed * 3.8);
    const minHp = this.trainingMode ? 1 : 0;
    if (victim === 'enemy') {
      this.enemyHitIdleSec = 0;
      this.lastHitDamage = bonus;
      this.comboDamage += bonus;
      this.enemyHp = Math.max(minHp, this.enemyHp - bonus);
      this.pushCallout(`WALL-SMASH! -${bonus}`, 'smash');
      if (!this.trainingMode && this.enemyHp <= 0) { this.phase = 'victory'; this.pushCallout('VICTORY BY WALL-SMASH!', 'warp'); }
    } else {
      this.playerHitIdleSec = 0;
      this.playerHp = Math.max(minHp, this.playerHp - bonus);
      this.pushCallout(`WALL-SMASHED! -${bonus}`, 'smash');
    }
  }

  private stepStatuses(dt: number): void {
    if (this.enemyStatus) {
      this.enemyStatus.remaining -= dt;
      this.enemyStatus.tickAccum += dt;
      if (this.enemyStatus.kind === 'Burn' && this.enemyStatus.tickAccum >= 1.0 && this.phase === 'active') {
        this.enemyStatus.tickAccum = 0;
        this.enemyHp = Math.max(1, this.enemyHp - 38);
      } else if (this.enemyStatus.kind === 'Shock' && this.enemyStatus.tickAccum >= 0.28 && this.phase === 'active') {
        this.enemyStatus.tickAccum = 0;
        const ep = this.ctx.enemy.root.position;
        const a = ep.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3.5, Math.random() * 4.2, (Math.random() - 0.5) * 3.5));
        const b = ep.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3.5, Math.random() * 4.2, (Math.random() - 0.5) * 3.5));
        this.ctx.particles.emitLightningArc(a, b, '#38bdf8', 0.18, 0.16);
      }
      if (this.enemyStatus.remaining <= 0) this.enemyStatus = null;
    }
    if (this.playerStatus) {
      this.playerStatus.remaining -= dt;
      this.playerStatus.tickAccum += dt;
      if (this.playerStatus.remaining <= 0) this.playerStatus = null;
    }
  }

  private triggerHitStop(shake = 0.7): void {
    this.hitStopRemaining = HIT_STOP_SEC;
    this.cameraShake = Math.max(this.cameraShake, shake);
    this.hitStopCount++;
  }

  private pushCallout(text: string, tone: CombatCallout['tone']): void {
    this.callouts.push({ id: this.calloutSeq++, text, tone });
    if (this.callouts.length > 6) this.callouts.shift();
  }
}
