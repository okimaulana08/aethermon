import type { ElementType } from './arena';
import type { BoneSocketName, MonsterStage } from './monster';
import type { ForceFieldType } from './physics';

export type AiStateName =
  | 'ORBIT_ENGAGE'
  | 'TAKE_COVER'
  | 'EVADE_DASH'
  | 'DESPERATION_WARP';

export type StatusEffectKind = 'Burn' | 'Shock' | 'VoidSlow';

export type SkillDeliveryKind = 'orb' | 'volley' | 'laser' | 'tornado' | 'pillar' | 'cataclysm' | 'overhead';

export type SkillGrade = 1 | 2 | 3 | 4;

export interface SkillDefinition {
  id: string;
  name: string;
  shortLabel: string;
  keyHint: string;
  element: ElementType;
  delivery: SkillDeliveryKind;
  grade: SkillGrade;
  minStage: MonsterStage;
  iconPath: string;
  vfxScale: number;
  power: number;
  chargeSec: number;
  cooldownSec: number;
  projectileSpeed: number;
  knockback: number;
  statusEffect?: StatusEffectKind;
  socket: BoneSocketName;
  forceType: ForceFieldType;
  forceRadius: number;
  forceStrength: number;
  lift?: number;
  spin?: number;
  duration?: number;
  isUltimate?: boolean;
  isSignature?: boolean;
  accentClass: string;
}

export interface HotbarSlotEntry {
  slot: number;
  skill: SkillDefinition;
  unlocked: boolean;
  requiredStage: MonsterStage;
}

export interface TowerObstacle {
  x: number;
  z: number;
  radius: number;
  height: number;
}

export interface IncomingProjectileInfo {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface AiTickInput {
  dt: number;
  elapsed: number;
  enemyPos: [number, number, number];
  enemyVel: [number, number, number];
  enemyHpRatio: number;
  enemyStage: 'Seed' | 'Rookie' | 'Champion' | 'Ultimate' | 'Sovereign';
  enemyHasWarped: boolean;
  isBossOrElite: boolean;
  playerPos: [number, number, number];
  playerChargingUltimate: boolean;
  playerSynchroEnergy: number;
  incomingProjectiles: IncomingProjectileInfo[];
  towers: TowerObstacle[];
}

export interface AiTickOutput {
  state: AiStateName;
  desiredVel: [number, number, number];
  fireBolt: boolean;
  triggerEvadeDash: boolean;
  evadeDir: [number, number, number];
  triggerDesperationWarp: boolean;
}

export interface DamageCalcInput {
  skillPower: number;
  attackerStat: number;
  defenderDef: number;
  attackerElement: ElementType;
  defenderElements: readonly ElementType[];
  isWallSmash?: boolean;
}

export interface DamageCalcOutput {
  damage: number;
  effectiveness: 'super' | 'resist' | 'neutral';
  critical: boolean;
}

export interface CombatCallout {
  id: number;
  text: string;
  tone: 'damage' | 'smash' | 'warp' | 'status' | 'evade';
}

export interface CombatSnapshot {
  phase: 'active' | 'victory' | 'defeat';
  combatEngaged: boolean;
  playerHp: number;
  playerMaxHp: number;
  enemyHp: number;
  enemyMaxHp: number;
  playerStatus: StatusEffectKind | null;
  enemyStatus: StatusEffectKind | null;
  enemyAiState: AiStateName;
  enemyWarped: boolean;
  workerReady: boolean;
  hitStopCount: number;
  wallSmashCount: number;
  activeMagicCircles: number;
  activeProjectiles: number;
  chargeSlot: number | null;
  chargeSkillName: string | null;
  chargeRatio: number;
  chargeElement: ElementType | null;
  trainingMode: boolean;
  trainingDummyPassive: boolean;
  lastHitDamage: number;
  comboDamage: number;
  cooldowns: Record<string, number>;
  recentCallouts: CombatCallout[];
}
