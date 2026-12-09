import type { ElementType, SectorId } from './arena';
import type { MonsterBaseStats } from './monster';

export type CoreKind = 'fire' | 'thunder' | 'dark' | 'sovereignCrest';

export type TrainableStatKey = keyof MonsterBaseStats;

export type CampaignNodeKind = 'patrol' | 'cache' | 'elite' | 'gatekeeper' | 'boss';

export type HubModalKind = 'none' | 'campaign' | 'lab' | 'fusion' | 'hatchery' | 'showcase';

export interface CoreInventory {
  fire: number;
  thunder: number;
  dark: number;
  sovereignCrest: number;
}

export interface CampaignProgress {
  currentSector: SectorId;
  clearedNodes: string[];
}

export interface PlayerProfile {
  bits: number;
  dataFragments: number;
  cores: CoreInventory;
  unlockedDex: string[];
  campaignProgress: CampaignProgress;
}

export interface OwnedMonster {
  uid: string;
  speciesId: string;
  level: number;
  exp: number;
  aptitudeBonus: number;
  trainedStats: MonsterBaseStats;
  equippedSkills: string[];
  skillPool: string[];
  currentHpRatio?: number;
}

export interface SaveDataV1 {
  saveVersion: 1;
  timestamp: number;
  playerProfile: PlayerProfile;
  activePartyUids: string[];
  roster: OwnedMonster[];
}

export interface NodeRewardSpec {
  bits: number;
  dataFragments: number;
  exp: number;
  guaranteedCore?: CoreKind;
  healPartyRatio?: number;
}

export interface CampaignNodeDef {
  id: string;
  sectorId: SectorId;
  tier: 1 | 2 | 3 | 4 | 5;
  branch?: 'left' | 'right';
  kind: CampaignNodeKind;
  title: string;
  subtitle: string;
  requiresAny: readonly string[];
  enemySpeciesId?: string;
  enemyLevel?: number;
  enemyHpMultiplier?: number;
  isBossOrElite?: boolean;
  reward: NodeRewardSpec;
}

export interface CampaignSectorDef {
  id: SectorId;
  order: 1 | 2 | 3;
  name: string;
  subtitle: string;
  elementTheme: ElementType;
  unlockRequiresNodeId: string | null;
  bossNodeId: string;
  nodes: readonly CampaignNodeDef[];
}

export interface FusionRecipe {
  id: string;
  resultSpeciesId: string;
  parentASpeciesId: string;
  parentBSpeciesId: string;
  minLevel: number;
  costBits: number;
  signatureSkillId: string;
  maxInheritedSkills: 2;
  statInheritRatio: number;
  lore: string;
}

export interface BattleRewardSummary {
  nodeId: string | null;
  nodeTitle: string;
  victory: boolean;
  bitsEarned: number;
  dataEarned: number;
  expEarned: number;
  coreEarned?: CoreKind;
  leveledUpTo?: number;
  unlockedSectorId?: SectorId;
}

export interface ActiveEncounterSpec {
  nodeId: string | null;
  nodeTitle: string;
  sectorId: SectorId;
  enemySpeciesId: string;
  enemyHpMultiplier: number;
  isBossOrElite: boolean;
}
