import type { ElementType } from './arena';

export type MonsterStage = 'Seed' | 'Rookie' | 'Champion' | 'Ultimate' | 'Sovereign';

export type MonsterAttribute = 'Code' | 'Wild' | 'Glitch';

export type AssetPipelineKind = 'procedural' | 'tripo3d' | 'meshy-ai';

export type MonsterAnimState = 'idle' | 'fly' | 'attack' | 'ultimate' | 'hit';

export type BoneSocketName = 'socket_mouth' | 'socket_weapon_r' | 'socket_core';

export interface MonsterBaseStats {
  hp: number;
  atk: number;
  def: number;
  int: number;
  spd: number;
}

export interface EvolutionRequirement {
  targetId: string;
  minLevel: number;
  minStat?: { stat: keyof MonsterBaseStats; value: number };
  requiredCore?: 'fire' | 'thunder' | 'dark' | 'sovereignCrest';
}

export interface MonsterPalette {
  primary: string;
  secondary: string;
  accent: string;
  eye: string;
  rim: string;
  wing: string;
}

export interface MonsterSpecies {
  id: string;
  name: string;
  stage: MonsterStage;
  attribute: MonsterAttribute;
  elements: readonly ElementType[];
  pipeline: AssetPipelineKind;
  isQuadruped?: boolean;
  isFusion?: boolean;
  targetHeight: number;
  modelYawOffset?: number;
  hasGlbWings?: boolean;
  wingAxis?: 'z' | 'x';
  wingXBounds?: readonly [number, number];
  wingMinY?: number;
  wingHingeY?: number;
  wingStartSpan?: number;
  wingPairs: 1 | 2;
  modelPath: string | null;
  iconPath: string | null;
  baseStats: MonsterBaseStats;
  evolvesTo: readonly EvolutionRequirement[];
  deEvolvesTo: string | null;
  signatureSkillId?: string;
  attackReleaseSec: number;
  ultimateReleaseSec: number;
  description: string;
  palette: MonsterPalette;
}

export interface MonsterRenderInfo {
  speciesId: string;
  speciesName: string;
  stage: MonsterStage;
  source: 'glb' | 'procedural';
  activeAnim: MonsterAnimState;
  dissolving: boolean;
  socketsFound: number;
}
