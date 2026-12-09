import { create } from 'zustand';
import { CAMPAIGN_NODES_BY_ID, isNodeUnlocked } from '../data/campaign.db';
import type { SectorId } from '../types/arena';
import type {
  ActiveEncounterSpec,
  BattleRewardSummary,
  HubModalKind,
  OwnedMonster,
  SaveDataV1,
  TrainableStatKey,
} from '../types/progression';
import {
  applyBattleOutcome,
  applyDeEvolution,
  applyEvolution,
  applyFusion,
  applyHatchEgg,
  applyStatTraining,
  type MutationOutcome,
} from './progressionActions';
import {
  clearAndResetSaveData,
  createDefaultSaveData,
  loadSaveData,
  parseSaveJson,
  persistSaveData,
  serializeSaveJson,
} from './saveManager';

export interface ActionResult {
  ok: boolean;
  message: string;
  createdUid?: string;
}

interface GameStoreState {
  save: SaveDataV1;
  hydrated: boolean;
  activeModal: HubModalKind;
  activeEncounter: ActiveEncounterSpec | null;
  lastReward: BattleRewardSummary | null;
  lastToast: string | null;

  hydrate: () => Promise<void>;
  setActiveModal: (modal: HubModalKind) => void;
  clearLastReward: () => void;
  clearToast: () => void;

  getLeadMonster: () => OwnedMonster;
  setActiveLead: (uid: string) => void;
  setCurrentSector: (sectorId: SectorId) => void;

  deployCampaignNode: (nodeId: string) => { ok: boolean; encounter?: ActiveEncounterSpec; message: string };
  claimCacheNode: (nodeId: string) => ActionResult;
  resolveBattleOutcome: (victory: boolean) => BattleRewardSummary;

  trainMonsterStat: (uid: string, stat: TrainableStatKey) => ActionResult;
  evolveMonster: (uid: string, targetSpeciesId: string) => ActionResult;
  deEvolveMonster: (uid: string, lockSkillId: string) => ActionResult;
  fuseMonsters: (
    recipeId: string,
    parentAUid: string,
    parentBUid: string,
    inheritedSkillIds: readonly string[],
  ) => ActionResult;
  hatchDigiEgg: (line: 'fire' | 'thunder' | 'dark') => ActionResult;

  exportSaveCode: () => string;
  importSaveCode: (rawJson: string) => Promise<ActionResult>;
  resetSaveProgress: () => Promise<void>;
}

export const useGameStore = create<GameStoreState>((set, get) => {
  const commitSave = (nextSave: SaveDataV1, extra?: Partial<GameStoreState>) => {
    const stamped: SaveDataV1 = { ...nextSave, timestamp: Date.now() };
    set({ save: stamped, ...extra });
    void persistSaveData(stamped);
  };

  const applyMutation = (out: MutationOutcome): ActionResult => {
    if (out.ok && out.nextSave) {
      commitSave(out.nextSave, out.toast ? { lastToast: out.toast } : undefined);
    }
    return { ok: out.ok, message: out.message, createdUid: out.createdUid };
  };

  return {
    save: createDefaultSaveData(),
    hydrated: false,
    activeModal: 'none',
    activeEncounter: null,
    lastReward: null,
    lastToast: null,

    hydrate: async () => {
      const loaded = await loadSaveData();
      set({ save: loaded, hydrated: true });
    },

    setActiveModal: (modal) => set({ activeModal: modal }),
    clearLastReward: () => set({ lastReward: null }),
    clearToast: () => set({ lastToast: null }),

    getLeadMonster: () => {
      const { save } = get();
      const leadUid = save.activePartyUids[0];
      return save.roster.find((m) => m.uid === leadUid) ?? save.roster[0];
    },

    setActiveLead: (uid) => {
      const { save } = get();
      if (!save.roster.some((m) => m.uid === uid)) return;
      const rest = save.activePartyUids.filter((id) => id !== uid);
      commitSave({ ...save, activePartyUids: [uid, ...rest].slice(0, 3) });
    },

    setCurrentSector: (sectorId) => {
      const { save } = get();
      commitSave({
        ...save,
        playerProfile: {
          ...save.playerProfile,
          campaignProgress: { ...save.playerProfile.campaignProgress, currentSector: sectorId },
        },
      });
    },

    deployCampaignNode: (nodeId) => {
      const { save } = get();
      const node = CAMPAIGN_NODES_BY_ID[nodeId];
      if (!node || !node.enemySpeciesId) return { ok: false, message: 'Node pertarungan tidak ditemukan.' };
      if (!isNodeUnlocked(node, save.playerProfile.campaignProgress.clearedNodes)) {
        return { ok: false, message: 'Selesaikan node sebelumnya terlebih dahulu.' };
      }

      const encounter: ActiveEncounterSpec = {
        nodeId: node.id,
        nodeTitle: node.title,
        sectorId: node.sectorId,
        enemySpeciesId: node.enemySpeciesId,
        enemyHpMultiplier: node.enemyHpMultiplier ?? 1.0,
        isBossOrElite: Boolean(node.isBossOrElite),
      };
      commitSave(
        {
          ...save,
          playerProfile: {
            ...save.playerProfile,
            campaignProgress: { ...save.playerProfile.campaignProgress, currentSector: node.sectorId },
          },
        },
        { activeEncounter: encounter, activeModal: 'none', lastReward: null },
      );
      return { ok: true, encounter, message: `Deploying to ${node.title}` };
    },

    claimCacheNode: (nodeId) => {
      const { save } = get();
      const node = CAMPAIGN_NODES_BY_ID[nodeId];
      if (!node || node.kind !== 'cache') return { ok: false, message: 'Bukan node Data Cache.' };
      if (!isNodeUnlocked(node, save.playerProfile.campaignProgress.clearedNodes)) {
        return { ok: false, message: 'Node belum terbuka.' };
      }
      const alreadyCleared = save.playerProfile.campaignProgress.clearedNodes.includes(node.id);
      const bonusData = alreadyCleared ? 10 : node.reward.dataFragments;
      const healRatio = node.reward.healPartyRatio ?? 0.5;
      const clearedNodes = alreadyCleared
        ? save.playerProfile.campaignProgress.clearedNodes
        : [...save.playerProfile.campaignProgress.clearedNodes, node.id];
      const partySet = new Set(save.activePartyUids);

      commitSave(
        {
          ...save,
          roster: save.roster.map((m) =>
            partySet.has(m.uid)
              ? { ...m, currentHpRatio: Math.min(1, (m.currentHpRatio ?? 1) + healRatio) }
              : m,
          ),
          playerProfile: {
            ...save.playerProfile,
            dataFragments: save.playerProfile.dataFragments + bonusData,
            campaignProgress: { ...save.playerProfile.campaignProgress, clearedNodes },
          },
        },
        { lastToast: `Data Cache diklaim! +${bonusData} Data Fragments & +50% HP Party.` },
      );
      return { ok: true, message: `+${bonusData} Data Fragments & +50% HP Party dipulihkan!` };
    },

    resolveBattleOutcome: (victory) => {
      const { save, activeEncounter } = get();
      const { nextSave, summary } = applyBattleOutcome(save, activeEncounter, victory);
      commitSave(nextSave, { lastReward: summary });
      return summary;
    },

    trainMonsterStat: (uid, stat) => applyMutation(applyStatTraining(get().save, uid, stat)),
    evolveMonster: (uid, targetSpeciesId) => applyMutation(applyEvolution(get().save, uid, targetSpeciesId)),
    deEvolveMonster: (uid, lockSkillId) => applyMutation(applyDeEvolution(get().save, uid, lockSkillId)),
    fuseMonsters: (recipeId, parentAUid, parentBUid, inheritedSkillIds) =>
      applyMutation(applyFusion(get().save, recipeId, parentAUid, parentBUid, inheritedSkillIds)),
    hatchDigiEgg: (line) => applyMutation(applyHatchEgg(get().save, line)),

    exportSaveCode: () => serializeSaveJson(get().save),

    importSaveCode: async (rawJson) => {
      const parsed = parseSaveJson(rawJson);
      if (!parsed.ok) return { ok: false, message: parsed.error };
      await persistSaveData(parsed.data);
      set({ save: parsed.data, lastToast: 'Save Data berhasil diimpor & disimpan ke IndexedDB!' });
      return { ok: true, message: 'Save Data berhasil diimpor dan dipulihkan!' };
    },

    resetSaveProgress: async () => {
      const fresh = await clearAndResetSaveData();
      set({
        save: fresh,
        activeEncounter: null,
        lastReward: null,
        lastToast: 'Save Data direset ke profil awal.',
      });
    },
  };
});
