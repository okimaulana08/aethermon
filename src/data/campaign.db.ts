import type { SectorId } from '../types/arena';
import type { MonsterBaseStats, MonsterSpecies } from '../types/monster';
import type { CampaignNodeDef, CampaignSectorDef, OwnedMonster } from '../types/progression';

export const TRAINING_COST_BITS = 200;
export const HATCH_EGG_COST_DATA = 40;
export const DE_EVOLVE_APTITUDE_STEP = 0.15;

export const TRAINING_GAINS: Readonly<MonsterBaseStats> = {
  hp: 60,
  atk: 14,
  def: 14,
  int: 14,
  spd: 14,
};

/** Blueprint Section 7.B: EXP_next = floor(100 * Level^1.35) */
export function getExpForNextLevel(level: number): number {
  return Math.floor(100 * Math.pow(Math.max(1, level), 1.35));
}

/** Computes effective combat stats: (Base + LevelGrowth + Trained) * (1 + AptitudeBonus). */
export function computeEffectiveStats(
  monster: OwnedMonster,
  species: MonsterSpecies,
): MonsterBaseStats {
  const lvGain = Math.max(0, monster.level - 1);
  const mult = 1 + Math.max(0, monster.aptitudeBonus);
  return {
    hp: Math.round((species.baseStats.hp + lvGain * 24 + monster.trainedStats.hp) * mult),
    atk: Math.round((species.baseStats.atk + lvGain * 5 + monster.trainedStats.atk) * mult),
    def: Math.round((species.baseStats.def + lvGain * 4 + monster.trainedStats.def) * mult),
    int: Math.round((species.baseStats.int + lvGain * 5 + monster.trainedStats.int) * mult),
    spd: Math.round((species.baseStats.spd + lvGain * 4 + monster.trainedStats.spd) * mult),
  };
}

/** Default combat skill pool unlocked by element & evolution stage. */
export function getSpeciesUnlockedSkills(species: MonsterSpecies): string[] {
  const skills = new Set<string>(['SKL_001']);
  const primary = species.elements[0];
  if (primary === 'Fire') {
    skills.add('SKL_103');
    if (species.stage !== 'Seed' && species.stage !== 'Rookie') skills.add('SKL_104');
  } else if (primary === 'Thunder') {
    skills.add('SKL_201');
    if (species.stage !== 'Seed' && species.stage !== 'Rookie') skills.add('SKL_204');
  } else {
    skills.add('SKL_304');
  }
  if (species.signatureSkillId) skills.add(species.signatureSkillId);
  return [...skills];
}

/**
 * 3-Sector Roguelite Campaign Map (Blueprint Section 7.A):
 * Each Sector has 5 progression tiers with a Tier-3 branching choice:
 * Left = Data Cache & Repair (+50% HP, +35 Data) | Right = Elite Anomaly (+1,100 Bits, 100% Core Drop).
 */
export const CAMPAIGN_SECTORS: readonly CampaignSectorDef[] = [
  {
    id: 'SEC_01',
    order: 1,
    name: 'Aether Sanctuary',
    subtitle: 'Sky Ruins · Lv. 5–18',
    elementTheme: 'Thunder',
    unlockRequiresNodeId: null,
    bossNodeId: 'SEC01_N5',
    nodes: [
      {
        id: 'SEC01_N1',
        sectorId: 'SEC_01',
        tier: 1,
        kind: 'patrol',
        title: 'Sanctuary Scout',
        subtitle: 'Patrol Battle · Voltfox',
        requiresAny: [],
        enemySpeciesId: 'MON_012',
        enemyLevel: 8,
        enemyHpMultiplier: 0.72,
        isBossOrElite: false,
        reward: { bits: 500, dataFragments: 20, exp: 150 },
      },
      {
        id: 'SEC01_N2',
        sectorId: 'SEC_01',
        tier: 2,
        kind: 'patrol',
        title: 'Courtyard Vanguard',
        subtitle: 'Patrol Battle · Kitsunevolt',
        requiresAny: ['SEC01_N1'],
        enemySpeciesId: 'MON_013C',
        enemyLevel: 12,
        enemyHpMultiplier: 0.85,
        isBossOrElite: false,
        reward: { bits: 500, dataFragments: 20, exp: 150 },
      },
      {
        id: 'SEC01_N3A',
        sectorId: 'SEC_01',
        tier: 3,
        branch: 'left',
        kind: 'cache',
        title: 'Data Cache & Repair',
        subtitle: 'Restore 50% Party HP + 35 Data',
        requiresAny: ['SEC01_N2'],
        reward: { bits: 0, dataFragments: 35, exp: 0, healPartyRatio: 0.5 },
      },
      {
        id: 'SEC01_N3B',
        sectorId: 'SEC_01',
        tier: 3,
        branch: 'right',
        kind: 'elite',
        title: 'Elite Anomaly: Storm Pack',
        subtitle: 'Empowered Volthound · 100% Thunder Core',
        requiresAny: ['SEC01_N2'],
        enemySpeciesId: 'MON_013B',
        enemyLevel: 16,
        enemyHpMultiplier: 1.15,
        isBossOrElite: true,
        reward: { bits: 1100, dataFragments: 25, exp: 260, guaranteedCore: 'thunder' },
      },
      {
        id: 'SEC01_N4',
        sectorId: 'SEC_01',
        tier: 4,
        kind: 'gatekeeper',
        title: 'Torii Gatekeeper',
        subtitle: '1v1 High Champion · Raikogarou',
        requiresAny: ['SEC01_N3A', 'SEC01_N3B'],
        enemySpeciesId: 'MON_013A',
        enemyLevel: 18,
        enemyHpMultiplier: 1.0,
        isBossOrElite: true,
        reward: { bits: 800, dataFragments: 25, exp: 300 },
      },
      {
        id: 'SEC01_N5',
        sectorId: 'SEC_01',
        tier: 5,
        kind: 'boss',
        title: 'Sector Boss: Raikogarou Prime',
        subtitle: 'Desperation Warp → Thundergarm',
        requiresAny: ['SEC01_N4'],
        enemySpeciesId: 'MON_013A',
        enemyLevel: 22,
        enemyHpMultiplier: 1.25,
        isBossOrElite: true,
        reward: { bits: 2000, dataFragments: 60, exp: 600, guaranteedCore: 'thunder' },
      },
    ],
  },
  {
    id: 'SEC_02',
    order: 2,
    name: 'Ignis Foundry',
    subtitle: 'Volcanic Core · Lv. 20–34',
    elementTheme: 'Fire',
    unlockRequiresNodeId: 'SEC01_N5',
    bossNodeId: 'SEC02_N5',
    nodes: [
      {
        id: 'SEC02_N1',
        sectorId: 'SEC_02',
        tier: 1,
        kind: 'patrol',
        title: 'Cinder Patrol',
        subtitle: 'Patrol Battle · Pyrodrake',
        requiresAny: [],
        enemySpeciesId: 'MON_003A',
        enemyLevel: 22,
        enemyHpMultiplier: 0.95,
        isBossOrElite: false,
        reward: { bits: 500, dataFragments: 20, exp: 150 },
      },
      {
        id: 'SEC02_N2',
        sectorId: 'SEC_02',
        tier: 2,
        kind: 'patrol',
        title: 'Magma Sentinel',
        subtitle: 'Patrol Battle · Magmadon',
        requiresAny: ['SEC02_N1'],
        enemySpeciesId: 'MON_003B',
        enemyLevel: 25,
        enemyHpMultiplier: 1.05,
        isBossOrElite: false,
        reward: { bits: 500, dataFragments: 20, exp: 150 },
      },
      {
        id: 'SEC02_N3A',
        sectorId: 'SEC_02',
        tier: 3,
        branch: 'left',
        kind: 'cache',
        title: 'Forge Cooling Vault',
        subtitle: 'Restore 50% Party HP + 35 Data',
        requiresAny: ['SEC02_N2'],
        reward: { bits: 0, dataFragments: 35, exp: 0, healPartyRatio: 0.5 },
      },
      {
        id: 'SEC02_N3B',
        sectorId: 'SEC_02',
        tier: 3,
        branch: 'right',
        kind: 'elite',
        title: 'Elite Anomaly: Solar Cabal',
        subtitle: 'Empowered Ignisage · 100% Fire Core',
        requiresAny: ['SEC02_N2'],
        enemySpeciesId: 'MON_003C',
        enemyLevel: 28,
        enemyHpMultiplier: 1.25,
        isBossOrElite: true,
        reward: { bits: 1100, dataFragments: 30, exp: 320, guaranteedCore: 'fire' },
      },
      {
        id: 'SEC02_N4',
        sectorId: 'SEC_02',
        tier: 4,
        kind: 'gatekeeper',
        title: 'Crucible Gatekeeper',
        subtitle: '1v1 High Champion · Pyrodrake Apex',
        requiresAny: ['SEC02_N3A', 'SEC02_N3B'],
        enemySpeciesId: 'MON_003A',
        enemyLevel: 30,
        enemyHpMultiplier: 1.2,
        isBossOrElite: true,
        reward: { bits: 800, dataFragments: 30, exp: 300 },
      },
      {
        id: 'SEC02_N5',
        sectorId: 'SEC_02',
        tier: 5,
        kind: 'boss',
        title: 'Sector Boss: Ignisaur Sovereign',
        subtitle: 'Ultimate Fire Knight · Desperation Warp',
        requiresAny: ['SEC02_N4'],
        enemySpeciesId: 'MON_004',
        enemyLevel: 34,
        enemyHpMultiplier: 1.35,
        isBossOrElite: true,
        reward: { bits: 2000, dataFragments: 60, exp: 600, guaranteedCore: 'fire' },
      },
    ],
  },
  {
    id: 'SEC_03',
    order: 3,
    name: 'Abyssal Mainframe',
    subtitle: 'Glitch Void · Lv. 35–50',
    elementTheme: 'Dark',
    unlockRequiresNodeId: 'SEC02_N5',
    bossNodeId: 'SEC03_N5',
    nodes: [
      {
        id: 'SEC03_N1',
        sectorId: 'SEC_03',
        tier: 1,
        kind: 'patrol',
        title: 'Glitch Stalker',
        subtitle: 'Patrol Battle · Voidreaper',
        requiresAny: [],
        enemySpeciesId: 'MON_023A',
        enemyLevel: 36,
        enemyHpMultiplier: 1.15,
        isBossOrElite: false,
        reward: { bits: 500, dataFragments: 20, exp: 150 },
      },
      {
        id: 'SEC03_N2',
        sectorId: 'SEC_03',
        tier: 2,
        kind: 'patrol',
        title: 'Bastion Firewall',
        subtitle: 'Patrol Battle · Aegisframe',
        requiresAny: ['SEC03_N1'],
        enemySpeciesId: 'MON_023B',
        enemyLevel: 39,
        enemyHpMultiplier: 1.25,
        isBossOrElite: false,
        reward: { bits: 500, dataFragments: 20, exp: 150 },
      },
      {
        id: 'SEC03_N3A',
        sectorId: 'SEC_03',
        tier: 3,
        branch: 'left',
        kind: 'cache',
        title: 'Encrypted Recovery Node',
        subtitle: 'Restore 50% Party HP + 35 Data',
        requiresAny: ['SEC03_N2'],
        reward: { bits: 0, dataFragments: 35, exp: 0, healPartyRatio: 0.5 },
      },
      {
        id: 'SEC03_N3B',
        sectorId: 'SEC_03',
        tier: 3,
        branch: 'right',
        kind: 'elite',
        title: 'Elite Anomaly: Rift Weaver',
        subtitle: 'Empowered Chronomancer · 100% Dark Core',
        requiresAny: ['SEC03_N2'],
        enemySpeciesId: 'MON_023C',
        enemyLevel: 42,
        enemyHpMultiplier: 1.35,
        isBossOrElite: true,
        reward: { bits: 1100, dataFragments: 35, exp: 400, guaranteedCore: 'dark' },
      },
      {
        id: 'SEC03_N4',
        sectorId: 'SEC_03',
        tier: 4,
        kind: 'gatekeeper',
        title: 'Singularity Gatekeeper',
        subtitle: '1v1 Ultimate · Omegawraith',
        requiresAny: ['SEC03_N3A', 'SEC03_N3B'],
        enemySpeciesId: 'MON_024',
        enemyLevel: 46,
        enemyHpMultiplier: 1.35,
        isBossOrElite: true,
        reward: { bits: 800, dataFragments: 35, exp: 300 },
      },
      {
        id: 'SEC03_N5',
        sectorId: 'SEC_03',
        tier: 5,
        kind: 'boss',
        title: 'Final Boss: Abyss-Overlord',
        subtitle: 'Sovereign Entity · Drops Sovereign Crest',
        requiresAny: ['SEC03_N4'],
        enemySpeciesId: 'MON_025',
        enemyLevel: 50,
        enemyHpMultiplier: 1.5,
        isBossOrElite: true,
        reward: { bits: 2000, dataFragments: 60, exp: 600, guaranteedCore: 'sovereignCrest' },
      },
    ],
  },
];

export const CAMPAIGN_NODES_BY_ID: Readonly<Record<string, CampaignNodeDef>> = Object.fromEntries(
  CAMPAIGN_SECTORS.flatMap((s) => s.nodes.map((n) => [n.id, n])),
);

export function getCampaignSector(id: SectorId): CampaignSectorDef {
  return CAMPAIGN_SECTORS.find((s) => s.id === id) ?? CAMPAIGN_SECTORS[0];
}

export function isSectorUnlocked(sector: CampaignSectorDef, clearedNodes: readonly string[]): boolean {
  if (!sector.unlockRequiresNodeId) return true;
  return clearedNodes.includes(sector.unlockRequiresNodeId);
}

export function isNodeUnlocked(node: CampaignNodeDef, clearedNodes: readonly string[]): boolean {
  const sector = getCampaignSector(node.sectorId);
  if (!isSectorUnlocked(sector, clearedNodes)) return false;
  if (node.requiresAny.length === 0) return true;
  return node.requiresAny.some((req) => clearedNodes.includes(req));
}
