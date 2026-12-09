import {
  CAMPAIGN_NODES_BY_ID,
  CAMPAIGN_SECTORS,
  computeEffectiveStats,
  DE_EVOLVE_APTITUDE_STEP,
  getExpForNextLevel,
  getSpeciesUnlockedSkills,
  HATCH_EGG_COST_DATA,
  TRAINING_COST_BITS,
  TRAINING_GAINS,
} from '../data/campaign.db';
import { getFusionRecipe } from '../data/fusions.db';
import { getMonsterSpecies } from '../data/monsters.db';
import type {
  ActiveEncounterSpec,
  BattleRewardSummary,
  CoreKind,
  OwnedMonster,
  SaveDataV1,
  TrainableStatKey,
} from '../types/progression';

export interface MutationOutcome {
  ok: boolean;
  message: string;
  nextSave?: SaveDataV1;
  toast?: string;
  createdUid?: string;
}

const EGG_SEED_SPECIES: Record<'fire' | 'thunder' | 'dark', string> = {
  fire: 'MON_001',
  thunder: 'MON_011',
  dark: 'MON_021',
};

function addDex(dex: readonly string[], speciesId: string): string[] {
  return dex.includes(speciesId) ? [...dex] : [...dex, speciesId];
}

function nextUid(roster: readonly OwnedMonster[]): string {
  let maxNum = roster.length;
  for (const m of roster) {
    const parsed = Number.parseInt(m.uid.replace(/^M_/, ''), 10);
    if (Number.isFinite(parsed) && parsed > maxNum) maxNum = parsed;
  }
  return `M_${String(maxNum + 1).padStart(3, '0')}`;
}

function applyExpCascade(monster: OwnedMonster, gainedExp: number): { updated: OwnedMonster; leveledUp: boolean } {
  let level = monster.level;
  let exp = monster.exp + gainedExp;
  let leveledUp = false;
  while (level < 99) {
    const needed = getExpForNextLevel(level);
    if (exp < needed) break;
    exp -= needed;
    level += 1;
    leveledUp = true;
  }
  return { updated: { ...monster, level, exp }, leveledUp };
}

export function applyBattleOutcome(
  save: SaveDataV1,
  activeEncounter: ActiveEncounterSpec | null,
  victory: boolean,
): { nextSave: SaveDataV1; summary: BattleRewardSummary } {
  const node = activeEncounter?.nodeId ? CAMPAIGN_NODES_BY_ID[activeEncounter.nodeId] : null;
  const title = node?.title ?? activeEncounter?.nodeTitle ?? 'Free Aerial Skirmish';

  if (!victory) {
    const consolationBits = 120;
    const consolationExp = 45;
    const leadUid = save.activePartyUids[0];
    const nextRoster = save.roster.map((m) =>
      m.uid === leadUid ? applyExpCascade(m, consolationExp).updated : m,
    );
    return {
      nextSave: {
        ...save,
        roster: nextRoster,
        playerProfile: { ...save.playerProfile, bits: save.playerProfile.bits + consolationBits },
      },
      summary: {
        nodeId: node?.id ?? null,
        nodeTitle: title,
        victory: false,
        bitsEarned: consolationBits,
        dataEarned: 0,
        expEarned: consolationExp,
      },
    };
  }

  const bitsEarned = node ? node.reward.bits : 450;
  const dataEarned = node ? node.reward.dataFragments : 15;
  const expEarned = node ? node.reward.exp : 140;
  const coreEarned: CoreKind | undefined = node?.reward.guaranteedCore;

  const prevCleared = save.playerProfile.campaignProgress.clearedNodes;
  const nextCleared = node && !prevCleared.includes(node.id) ? [...prevCleared, node.id] : prevCleared;
  const unlockedSector = CAMPAIGN_SECTORS.find(
    (s) => s.unlockRequiresNodeId === node?.id && !prevCleared.includes(node.id),
  );

  const leadUid = save.activePartyUids[0];
  const partySet = new Set(save.activePartyUids);
  let leveledUpTo: number | undefined;
  const nextRoster = save.roster.map((m) => {
    if (!partySet.has(m.uid)) return m;
    const gain = m.uid === leadUid ? expEarned : Math.round(expEarned * 0.55);
    const res = applyExpCascade(m, gain);
    if (m.uid === leadUid && res.leveledUp) leveledUpTo = res.updated.level;
    return { ...res.updated, currentHpRatio: 1 };
  });

  const nextCores = { ...save.playerProfile.cores };
  if (coreEarned) nextCores[coreEarned] += 1;
  let nextDex = save.playerProfile.unlockedDex;
  if (activeEncounter?.enemySpeciesId) nextDex = addDex(nextDex, activeEncounter.enemySpeciesId);

  return {
    nextSave: {
      ...save,
      roster: nextRoster,
      playerProfile: {
        ...save.playerProfile,
        bits: save.playerProfile.bits + bitsEarned,
        dataFragments: save.playerProfile.dataFragments + dataEarned,
        cores: nextCores,
        unlockedDex: nextDex,
        campaignProgress: {
          currentSector: unlockedSector?.id ?? save.playerProfile.campaignProgress.currentSector,
          clearedNodes: nextCleared,
        },
      },
    },
    summary: {
      nodeId: node?.id ?? null,
      nodeTitle: title,
      victory: true,
      bitsEarned,
      dataEarned,
      expEarned,
      coreEarned,
      leveledUpTo,
      unlockedSectorId: unlockedSector?.id,
    },
  };
}

export function applyStatTraining(save: SaveDataV1, uid: string, stat: TrainableStatKey): MutationOutcome {
  if (save.playerProfile.bits < TRAINING_COST_BITS) {
    return { ok: false, message: `Bits tidak cukup (butuh ${TRAINING_COST_BITS} Bits).` };
  }
  if (!save.roster.some((m) => m.uid === uid)) return { ok: false, message: 'Monster tidak ditemukan.' };
  const gain = TRAINING_GAINS[stat];
  const nextRoster = save.roster.map((m) =>
    m.uid === uid ? { ...m, trainedStats: { ...m.trainedStats, [stat]: m.trainedStats[stat] + gain } } : m,
  );
  return {
    ok: true,
    message: `Training berhasil! +${gain} ${stat.toUpperCase()} (-${TRAINING_COST_BITS} Bits)`,
    nextSave: {
      ...save,
      roster: nextRoster,
      playerProfile: { ...save.playerProfile, bits: save.playerProfile.bits - TRAINING_COST_BITS },
    },
  };
}

export function applyEvolution(save: SaveDataV1, uid: string, targetSpeciesId: string): MutationOutcome {
  const monster = save.roster.find((m) => m.uid === uid);
  if (!monster) return { ok: false, message: 'Monster tidak ditemukan.' };
  const currSpecies = getMonsterSpecies(monster.speciesId);
  const req = currSpecies.evolvesTo.find((e) => e.targetId === targetSpeciesId);
  if (!req) return { ok: false, message: 'Jalur evolusi tidak valid.' };
  if (monster.level < req.minLevel) {
    return { ok: false, message: `Butuh minimal Lv.${req.minLevel} (saat ini Lv.${monster.level}).` };
  }
  const eff = computeEffectiveStats(monster, currSpecies);
  if (req.minStat && eff[req.minStat.stat] < req.minStat.value) {
    return { ok: false, message: `Butuh ${req.minStat.stat.toUpperCase()} >= ${req.minStat.value} (saat ini ${eff[req.minStat.stat]}).` };
  }
  const nextCores = { ...save.playerProfile.cores };
  if (req.requiredCore) {
    if (nextCores[req.requiredCore] < 1) return { ok: false, message: `Butuh 1x ${req.requiredCore} Core.` };
    nextCores[req.requiredCore] -= 1;
  }

  const nextSpecies = getMonsterSpecies(targetSpeciesId);
  const unlocked = getSpeciesUnlockedSkills(nextSpecies);
  const nextRoster = save.roster.map((m) =>
    m.uid === uid
      ? {
          ...m,
          speciesId: targetSpeciesId,
          skillPool: [...new Set([...m.skillPool, ...unlocked])],
          equippedSkills: [...new Set([...m.equippedSkills, ...unlocked])].slice(0, 6),
        }
      : m,
  );
  return {
    ok: true,
    message: `${currSpecies.name} berevolusi menjadi ${nextSpecies.name}!`,
    toast: `Evolution berhasil! ${currSpecies.name} → ${nextSpecies.name}!`,
    nextSave: {
      ...save,
      roster: nextRoster,
      playerProfile: {
        ...save.playerProfile,
        cores: nextCores,
        unlockedDex: addDex(save.playerProfile.unlockedDex, targetSpeciesId),
      },
    },
  };
}

export function applyDeEvolution(save: SaveDataV1, uid: string, lockSkillId: string): MutationOutcome {
  const monster = save.roster.find((m) => m.uid === uid);
  if (!monster) return { ok: false, message: 'Monster tidak ditemukan.' };
  const currSpecies = getMonsterSpecies(monster.speciesId);
  if (!currSpecies.deEvolvesTo) {
    return { ok: false, message: `${currSpecies.name} sudah di tahap paling awal (Seed).` };
  }
  const prevSpecies = getMonsterSpecies(currSpecies.deEvolvesTo);
  const nextAptitude = Number((monster.aptitudeBonus + DE_EVOLVE_APTITUDE_STEP).toFixed(2));
  const lockedPool = [...new Set([...monster.skillPool, lockSkillId, ...getSpeciesUnlockedSkills(prevSpecies)])];

  const nextRoster = save.roster.map((m) =>
    m.uid === uid
      ? {
          ...m,
          speciesId: prevSpecies.id,
          level: 1,
          exp: 0,
          aptitudeBonus: nextAptitude,
          skillPool: lockedPool,
          equippedSkills: [...new Set([lockSkillId, ...m.equippedSkills])].slice(0, 6),
        }
      : m,
  );
  return {
    ok: true,
    message: `Regresi ke ${prevSpecies.name} Lv.1 selesai! Aptitude permanen +15% (total +${Math.round(nextAptitude * 100)}%).`,
    toast: `De-Evolution ke ${prevSpecies.name} Lv.1! Aptitude permanen +${Math.round(nextAptitude * 100)}%.`,
    nextSave: {
      ...save,
      roster: nextRoster,
      playerProfile: {
        ...save.playerProfile,
        unlockedDex: addDex(save.playerProfile.unlockedDex, prevSpecies.id),
      },
    },
  };
}

export function applyFusion(
  save: SaveDataV1,
  recipeId: string,
  parentAUid: string,
  parentBUid: string,
  inheritedSkillIds: readonly string[],
): MutationOutcome {
  const recipe = getFusionRecipe(recipeId);
  if (!recipe) return { ok: false, message: 'Resep DNA Fusion tidak ditemukan.' };
  if (parentAUid === parentBUid) return { ok: false, message: 'Pilih dua monster induk berbeda.' };
  if (save.playerProfile.bits < recipe.costBits) {
    return { ok: false, message: `Bits tidak cukup (butuh ${recipe.costBits} Bits).` };
  }
  const parentA = save.roster.find((m) => m.uid === parentAUid);
  const parentB = save.roster.find((m) => m.uid === parentBUid);
  if (!parentA || !parentB) return { ok: false, message: 'Monster induk tidak ditemukan.' };
  if (parentA.speciesId !== recipe.parentASpeciesId || parentB.speciesId !== recipe.parentBSpeciesId) {
    return { ok: false, message: 'Spesies induk tidak sesuai resep DNA Jogress.' };
  }
  if (parentA.level < recipe.minLevel || parentB.level < recipe.minLevel) {
    return { ok: false, message: `Kedua induk wajib minimal Lv.${recipe.minLevel}.` };
  }

  const r = recipe.statInheritRatio;
  const resultSpecies = getMonsterSpecies(recipe.resultSpeciesId);
  const skillPool = [...new Set(['SKL_001', recipe.signatureSkillId, ...inheritedSkillIds.slice(0, recipe.maxInheritedSkills)])];
  const newUid = nextUid(save.roster);

  const fused: OwnedMonster = {
    uid: newUid,
    speciesId: resultSpecies.id,
    level: Math.max(35, Math.floor((parentA.level + parentB.level) / 2)),
    exp: 0,
    aptitudeBonus: Number(Math.max(parentA.aptitudeBonus, parentB.aptitudeBonus, 0.15).toFixed(2)),
    trainedStats: {
      hp: Math.round((parentA.trainedStats.hp + parentB.trainedStats.hp) * r),
      atk: Math.round((parentA.trainedStats.atk + parentB.trainedStats.atk) * r),
      def: Math.round((parentA.trainedStats.def + parentB.trainedStats.def) * r),
      int: Math.round((parentA.trainedStats.int + parentB.trainedStats.int) * r),
      spd: Math.round((parentA.trainedStats.spd + parentB.trainedStats.spd) * r),
    },
    equippedSkills: [...skillPool],
    skillPool,
    currentHpRatio: 1,
  };

  const remaining = save.roster.filter((m) => m.uid !== parentAUid && m.uid !== parentBUid);
  const nextParty = [newUid, ...save.activePartyUids.filter((id) => id !== parentAUid && id !== parentBUid)].slice(0, 3);
  return {
    ok: true,
    createdUid: newUid,
    message: `DNA Jogress Fusion berhasil! ${resultSpecies.name} lahir dengan ${recipe.signatureSkillId}!`,
    toast: `DNA JOGRESS SUKSES! ${resultSpecies.name} bergabung ke tim aktif!`,
    nextSave: {
      ...save,
      roster: [fused, ...remaining],
      activePartyUids: nextParty,
      playerProfile: {
        ...save.playerProfile,
        bits: save.playerProfile.bits - recipe.costBits,
        unlockedDex: addDex(save.playerProfile.unlockedDex, resultSpecies.id),
      },
    },
  };
}

export function applyHatchEgg(save: SaveDataV1, line: 'fire' | 'thunder' | 'dark'): MutationOutcome {
  if (save.playerProfile.dataFragments < HATCH_EGG_COST_DATA) {
    return { ok: false, message: `Data Fragments tidak cukup (butuh ${HATCH_EGG_COST_DATA} Data).` };
  }
  const speciesId = EGG_SEED_SPECIES[line];
  const species = getMonsterSpecies(speciesId);
  const uid = nextUid(save.roster);
  const baseSkills = getSpeciesUnlockedSkills(species);
  const newborn: OwnedMonster = {
    uid,
    speciesId,
    level: 1,
    exp: 0,
    aptitudeBonus: 0,
    trainedStats: { hp: 0, atk: 0, def: 0, int: 0, spd: 0 },
    equippedSkills: [...baseSkills],
    skillPool: [...baseSkills],
    currentHpRatio: 1,
  };
  return {
    ok: true,
    createdUid: uid,
    message: `Telur menetas! ${species.name} Lv.1 ditambahkan ke Roster.`,
    toast: `Digi-Egg menetas menjadi ${species.name} (${uid})!`,
    nextSave: {
      ...save,
      roster: [...save.roster, newborn],
      playerProfile: {
        ...save.playerProfile,
        dataFragments: save.playerProfile.dataFragments - HATCH_EGG_COST_DATA,
        unlockedDex: addDex(save.playerProfile.unlockedDex, speciesId),
      },
    },
  };
}
