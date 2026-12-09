import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { MONSTER_SPECIES_LIST } from '../data/monsters.db';
import type { SaveDataV1 } from '../types/progression';

const VALID_SPECIES_IDS = new Set(MONSTER_SPECIES_LIST.map((s) => s.id));

const DB_NAME = 'aethermon-3d-db';
const DB_VERSION = 1;
const STORE_NAME = 'saves';
const PRIMARY_KEY = 'primary';

interface AethermonDbSchema extends DBSchema {
  saves: {
    key: string;
    value: SaveDataV1;
  };
}

let dbPromise: Promise<IDBPDatabase<AethermonDbSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<AethermonDbSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<AethermonDbSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Default starter save matching Blueprint Section 7.C schema.
 * Starts with Dracobit (active lead), Voltfox, Spectron, plus 2 Reserve Lv.35 Ultimates
 * in Lab Storage so Evolution, De-Evolution, Hatching, and DNA Jogress Fusion are all playable.
 */
export function createDefaultSaveData(): SaveDataV1 {
  return {
    saveVersion: 1,
    timestamp: Date.now(),
    playerProfile: {
      bits: 4500,
      dataFragments: 120,
      cores: { fire: 2, thunder: 2, dark: 2, sovereignCrest: 0 },
      unlockedDex: [
        'MON_001',
        'MON_002',
        'MON_011',
        'MON_012',
        'MON_021',
        'MON_022',
        'MON_004',
        'MON_014',
      ],
      campaignProgress: {
        currentSector: 'SEC_01',
        clearedNodes: [],
      },
    },
    activePartyUids: ['M_001', 'M_002', 'M_003'],
    roster: [
      {
        uid: 'M_001',
        speciesId: 'MON_002',
        level: 15,
        exp: 420,
        aptitudeBonus: 0.0,
        trainedStats: { hp: 120, atk: 42, def: 14, int: 14, spd: 28 },
        equippedSkills: ['SKL_001', 'SKL_103', 'SKL_104', 'SKL_201', 'SKL_204', 'SKL_304'],
        skillPool: ['SKL_001', 'SKL_103', 'SKL_104', 'SKL_201', 'SKL_204', 'SKL_304'],
        currentHpRatio: 1,
      },
      {
        uid: 'M_002',
        speciesId: 'MON_012',
        level: 14,
        exp: 240,
        aptitudeBonus: 0.0,
        trainedStats: { hp: 60, atk: 28, def: 14, int: 14, spd: 28 },
        equippedSkills: ['SKL_001', 'SKL_201', 'SKL_204'],
        skillPool: ['SKL_001', 'SKL_201', 'SKL_204'],
        currentHpRatio: 1,
      },
      {
        uid: 'M_003',
        speciesId: 'MON_022',
        level: 14,
        exp: 210,
        aptitudeBonus: 0.0,
        trainedStats: { hp: 60, atk: 14, def: 14, int: 42, spd: 14 },
        equippedSkills: ['SKL_001', 'SKL_304'],
        skillPool: ['SKL_001', 'SKL_304'],
        currentHpRatio: 1,
      },
      {
        uid: 'M_004',
        speciesId: 'MON_004',
        level: 35,
        exp: 120,
        aptitudeBonus: 0.15,
        trainedStats: { hp: 240, atk: 70, def: 42, int: 42, spd: 56 },
        equippedSkills: ['SKL_001', 'SKL_103', 'SKL_104'],
        skillPool: ['SKL_001', 'SKL_103', 'SKL_104'],
        currentHpRatio: 1,
      },
      {
        uid: 'M_005',
        speciesId: 'MON_014',
        level: 35,
        exp: 95,
        aptitudeBonus: 0.15,
        trainedStats: { hp: 180, atk: 84, def: 28, int: 42, spd: 70 },
        equippedSkills: ['SKL_001', 'SKL_201', 'SKL_204'],
        skillPool: ['SKL_001', 'SKL_201', 'SKL_204'],
        currentHpRatio: 1,
      },
    ],
  };
}

export function validateSaveData(raw: unknown): SaveDataV1 | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Partial<SaveDataV1>;
  if (data.saveVersion !== 1) return null;
  if (!data.playerProfile || typeof data.playerProfile !== 'object') return null;
  if (!Array.isArray(data.roster) || data.roster.length === 0) return null;
  if (!Array.isArray(data.activePartyUids) || data.activePartyUids.length === 0) return null;

  const p = data.playerProfile;
  if (typeof p.bits !== 'number' || typeof p.dataFragments !== 'number' || !p.cores) return null;

  const validRoster = data.roster.filter(
    (m) =>
      m &&
      typeof m.uid === 'string' &&
      typeof m.speciesId === 'string' &&
      VALID_SPECIES_IDS.has(m.speciesId) &&
      typeof m.level === 'number' &&
      m.trainedStats,
  );
  if (validRoster.length === 0) return null;

  const validUids = new Set(validRoster.map((m) => m.uid));
  const party = data.activePartyUids.filter((id) => validUids.has(id));
  if (party.length === 0) party.push(validRoster[0].uid);

  return {
    saveVersion: 1,
    timestamp: typeof data.timestamp === 'number' ? data.timestamp : Date.now(),
    playerProfile: {
      bits: Math.max(0, Math.floor(p.bits)),
      dataFragments: Math.max(0, Math.floor(p.dataFragments)),
      cores: {
        fire: Math.max(0, Math.floor(p.cores.fire ?? 0)),
        thunder: Math.max(0, Math.floor(p.cores.thunder ?? 0)),
        dark: Math.max(0, Math.floor(p.cores.dark ?? 0)),
        sovereignCrest: Math.max(0, Math.floor(p.cores.sovereignCrest ?? 0)),
      },
      unlockedDex: Array.isArray(p.unlockedDex)
        ? [...new Set(p.unlockedDex.filter((id) => VALID_SPECIES_IDS.has(id)))]
        : ['MON_002'],
      campaignProgress: {
        currentSector:
          p.campaignProgress?.currentSector === 'SEC_02' ||
          p.campaignProgress?.currentSector === 'SEC_03'
            ? p.campaignProgress.currentSector
            : 'SEC_01',
        clearedNodes: Array.isArray(p.campaignProgress?.clearedNodes)
          ? [...new Set(p.campaignProgress.clearedNodes.filter((n) => typeof n === 'string'))]
          : [],
      },
    },
    activePartyUids: party.slice(0, 3),
    roster: validRoster,
  };
}

export async function loadSaveData(): Promise<SaveDataV1> {
  try {
    const db = await getDb();
    const stored = await db.get(STORE_NAME, PRIMARY_KEY);
    const validated = validateSaveData(stored);
    if (validated) return validated;
  } catch {
    // Fallback cleanly if IndexedDB is restricted in a private browser context
  }
  const fresh = createDefaultSaveData();
  await persistSaveData(fresh);
  return fresh;
}

export async function persistSaveData(data: SaveDataV1): Promise<void> {
  try {
    const db = await getDb();
    await db.put(STORE_NAME, { ...data, timestamp: Date.now() }, PRIMARY_KEY);
  } catch {
    // Non-fatal in private browsing / quota edge cases
  }
}

export async function clearAndResetSaveData(): Promise<SaveDataV1> {
  const fresh = createDefaultSaveData();
  await persistSaveData(fresh);
  return fresh;
}

export function serializeSaveJson(data: SaveDataV1): string {
  return JSON.stringify(data, null, 2);
}

export function parseSaveJson(jsonText: string): { ok: true; data: SaveDataV1 } | { ok: false; error: string } {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    const validated = validateSaveData(parsed);
    if (!validated) {
      return { ok: false, error: 'Format Save Data tidak valid atau versi tidak cocok (saveVersion: 1).' };
    }
    return { ok: true, data: validated };
  } catch {
    return { ok: false, error: 'JSON rusak — periksa kembali teks Save Code yang ditempel.' };
  }
}
