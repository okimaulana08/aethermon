import {
  BookOpen,
  Copy,
  Database,
  Download,
  Egg,
  Lock,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { HATCH_EGG_COST_DATA } from '../data/campaign.db';
import { getMonsterSpecies, MONSTER_SPECIES_LIST } from '../data/monsters.db';
import { useGameStore } from '../store/useGameStore';
import { ArcaneHoloRing, MonsterPortraitArt } from './gameArt';

interface HatcheryDexProps {
  onClose: () => void;
  onSyncLeadToArena: (speciesId: string, effectiveHp: number) => void;
}

type ModalTab = 'hatchery' | 'dex' | 'save';
type DexFilter = 'All' | 'Fire' | 'Thunder' | 'Dark' | 'Fusion';

const EGG_PODS = [
  {
    line: 'fire' as const,
    title: 'Dragon Fire Egg',
    attribute: 'Code · Fire',
    seed: 'Cinderbit (MON_001)',
    lineage: 'Dracobit → Pyrodrake / Magmadon / Ignisage → Sol-Kaiser',
    img: '/ui/egg_fire.png',
    ringHex: '#fb923c',
    border: 'border-orange-300/50',
  },
  {
    line: 'thunder' as const,
    title: 'Storm Thunder Egg',
    attribute: 'Wild · Thunder',
    seed: 'Sparkpup (MON_011)',
    lineage: 'Voltfox → Raikogarou / Volthound / Kitsunevolt → Raijin-Fenrir',
    img: '/ui/egg_thunder.png',
    ringHex: '#38bdf8',
    border: 'border-sky-300/50',
  },
  {
    line: 'dark' as const,
    title: 'Void Glitch Egg',
    attribute: 'Glitch · Dark',
    seed: 'Nullbyte (MON_021)',
    lineage: 'Spectron → Voidreaper / Aegisframe / Chronomancer → Abyss-Overlord',
    img: '/ui/egg_dark.png',
    ringHex: '#d946ef',
    border: 'border-fuchsia-300/50',
  },
] as const;

export function HatcheryDex({ onClose, onSyncLeadToArena }: HatcheryDexProps) {
  const save = useGameStore((s) => s.save);
  const hatchDigiEgg = useGameStore((s) => s.hatchDigiEgg);
  const exportSaveCode = useGameStore((s) => s.exportSaveCode);
  const importSaveCode = useGameStore((s) => s.importSaveCode);
  const resetSaveProgress = useGameStore((s) => s.resetSaveProgress);

  const [tab, setTab] = useState<ModalTab>('hatchery');
  const [dexFilter, setDexFilter] = useState<DexFilter>('All');
  const [importText, setImportText] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const unlockedSet = new Set(save.playerProfile.unlockedDex);
  const completionPct = Math.round((unlockedSet.size / MONSTER_SPECIES_LIST.length) * 100);
  const filteredSpecies = MONSTER_SPECIES_LIST.filter((sp) => {
    if (dexFilter === 'All') return true;
    if (dexFilter === 'Fusion') return Boolean(sp.isFusion);
    return sp.elements.includes(dexFilter);
  });

  const handleHatch = (line: 'fire' | 'thunder' | 'dark') => {
    const res = hatchDigiEgg(line);
    setNotice({ ok: res.ok, text: res.message });
  };

  const handleCopySave = async () => {
    const json = exportSaveCode();
    try {
      await navigator.clipboard.writeText(json);
      setNotice({ ok: true, text: 'Save JSON berhasil disalin ke clipboard!' });
    } catch {
      setImportText(json);
      setNotice({ ok: true, text: 'Save JSON ditampilkan di kotak bawah untuk disalin manual.' });
    }
  };

  const handleDownloadSave = () => {
    const json = exportSaveCode();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aethermon-save-v1-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice({ ok: true, text: 'File backup .json berhasil diunduh!' });
  };

  const handleImport = async () => {
    const res = await importSaveCode(importText.trim());
    setNotice({ ok: res.ok, text: res.message });
    if (res.ok) {
      const lead = useGameStore.getState().getLeadMonster();
      const sp = getMonsterSpecies(lead.speciesId);
      onSyncLeadToArena(sp.id, sp.baseStats.hp * 2);
      setImportText('');
    }
  };

  const handleReset = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    await resetSaveProgress();
    setConfirmReset(false);
    const lead = useGameStore.getState().getLeadMonster();
    const sp = getMonsterSpecies(lead.speciesId);
    onSyncLeadToArena(sp.id, sp.baseStats.hp * 2);
    setNotice({ ok: true, text: 'Save Data IndexedDB berhasil direset ke awal!' });
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex flex-col overflow-hidden bg-slate-950 animate-game-screen select-none">
      {/* Full-Screen Enchanted Crystal Sanctuary & Archive Backdrop */}
      <img
        src="/ui/bg_hatchery_dex.jpg"
        alt="Crystal Digi-Egg Sanctuary"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-85"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/35 to-slate-950/92" />

      {/* Top Gilded Sanctuary Header */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-emerald-300/25 bg-slate-950/60 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full border border-emerald-300/70 bg-emerald-500/20 shadow-[0_0_16px_rgba(52,211,153,0.45)]">
            <BookOpen className="h-4 w-4 text-emerald-200" />
          </div>
          <div>
            <h2 className="game-title-glow text-sm font-black tracking-[0.22em] uppercase text-emerald-100 sm:text-base">
              Sanctuary Hatchery & Digi-Dex
            </h2>
            <p className="font-mono text-[10px] tracking-widest uppercase text-amber-200/80">
              Archive Completion: {unlockedSet.size}/{MONSTER_SPECIES_LIST.length} ({completionPct}%)
            </p>
          </div>
        </div>

        {/* 3 Game Sanctuary Mode Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'hatchery' as const, label: 'Digi-Egg Hatchery', icon: Egg },
            { id: 'dex' as const, label: `Digi-Dex (${unlockedSet.size}/24)`, icon: BookOpen },
            { id: 'save' as const, label: 'Save & Backup', icon: Database },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setNotice(null);
                  setConfirmReset(false);
                }}
                className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[11px] font-black tracking-wider uppercase transition cursor-pointer ${
                  active
                    ? 'border-emerald-300 bg-emerald-500/30 text-white shadow-[0_0_20px_rgba(52,211,153,0.4)]'
                    : 'border-white/20 bg-slate-950/70 text-slate-300 hover:border-emerald-300/50'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <span className="rounded-full border border-cyan-300/50 bg-slate-950/75 px-3 py-1 font-mono text-xs font-bold text-cyan-200">
            {save.playerProfile.dataFragments} Data Fragments
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Hatchery & Dex"
            className="flex items-center gap-1.5 rounded-full border border-white/25 bg-slate-950/80 px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-white hover:border-amber-200 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            <span>Arena</span>
          </button>
        </div>
      </header>

      {/* Main Content Stage */}
      <div className="game-scroll relative z-10 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-6xl space-y-5">
          {notice && (
            <div
              className={`rounded-full border px-4 py-1.5 text-center text-xs font-bold backdrop-blur-md ${
                notice.ok
                  ? 'border-emerald-300/55 bg-emerald-950/80 text-emerald-200'
                  : 'border-rose-300/55 bg-rose-950/80 text-rose-200'
              }`}
            >
              {notice.text}
            </div>
          )}

          {/* TAB 1: CRYSTAL DIGI-EGG INCUBATORS */}
          {tab === 'hatchery' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {EGG_PODS.map((egg) => (
                  <div
                    key={egg.line}
                    className={`game-panel flex flex-col items-center justify-between gap-4 p-5 text-center ${egg.border}`}
                  >
                    <span className="rounded-full border border-white/15 bg-slate-950/80 px-3 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-amber-200">
                      {egg.attribute}
                    </span>

                    {/* Levitating Illustrated Digi-Egg inside Arcane Ring */}
                    <div className="relative my-2 flex h-44 w-44 items-center justify-center">
                      <div className="absolute">
                        <ArcaneHoloRing accentHex={egg.ringHex} sizeClass="h-44 w-44" />
                      </div>
                      <img
                        src={egg.img}
                        alt={egg.title}
                        className="relative z-10 h-36 w-36 object-contain animate-egg-wobble"
                        style={{ filter: `drop-shadow(0 12px 24px ${egg.ringHex}88)` }}
                      />
                    </div>

                    <div className="space-y-1">
                      <h3 className="game-title-glow text-base font-black tracking-wide uppercase text-white">
                        {egg.title}
                      </h3>
                      <div className="font-mono text-[11px] font-bold text-cyan-200">
                        Menetas: {egg.seed}
                      </div>
                      <p className="text-[11px] text-slate-300">{egg.lineage}</p>
                    </div>

                    <button
                      type="button"
                      disabled={save.playerProfile.dataFragments < HATCH_EGG_COST_DATA}
                      onClick={() => handleHatch(egg.line)}
                      className="game-btn-gold w-full py-2.5 text-xs font-black tracking-[0.16em] uppercase cursor-pointer disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      Tetaskan ({HATCH_EGG_COST_DATA} Data)
                    </button>
                  </div>
                ))}
              </div>

              <div className="game-panel p-4">
                <div className="mb-2 font-mono text-[10px] font-black tracking-[0.18em] uppercase text-emerald-200">
                  Monster di Roster Saat Ini ({save.roster.length})
                </div>
                <div className="flex flex-wrap gap-2">
                  {save.roster.map((m) => {
                    const sp = getMonsterSpecies(m.speciesId);
                    return (
                      <div
                        key={m.uid}
                        className="flex items-center gap-2 rounded-full border border-white/15 bg-slate-950/80 px-3 py-1 font-mono text-[11px] text-slate-200"
                      >
                        <strong className="text-white">{sp.name}</strong>
                        <span className="text-amber-300">Lv.{m.level}</span>
                        <span className="text-slate-400">({m.uid})</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: COLLECTIBLE HOLO-CARD DIGI-DEX */}
          {tab === 'dex' && (
            <div className="space-y-4">
              <div className="game-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex flex-wrap gap-1.5">
                  {(['All', 'Fire', 'Thunder', 'Dark', 'Fusion'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setDexFilter(f)}
                      className={`rounded-full border px-3.5 py-1 text-[11px] font-black tracking-wider uppercase transition cursor-pointer ${
                        dexFilter === f
                          ? 'border-amber-300 bg-amber-400/25 text-white'
                          : 'border-white/15 bg-slate-950/70 text-slate-300 hover:text-white'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2.5 font-mono text-xs">
                  <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-400 to-amber-300"
                      style={{ width: `${completionPct}%` }}
                    />
                  </div>
                  <span className="font-bold text-emerald-300">
                    {unlockedSet.size} / {MONSTER_SPECIES_LIST.length}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredSpecies.map((sp) => {
                  const unlocked = unlockedSet.has(sp.id);
                  return (
                    <div
                      key={sp.id}
                      className={`game-panel flex items-center gap-3.5 p-3.5 transition ${
                        unlocked ? 'hover:border-amber-300/65' : 'opacity-60'
                      }`}
                    >
                      <div className="shrink-0">
                        {unlocked ? (
                          <MonsterPortraitArt species={sp} size="md" />
                        ) : (
                          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-slate-950/90">
                            <Lock className="h-5 w-5 text-slate-500" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-sm font-black text-white">
                            {unlocked ? sp.name : '??? (Belum Ditemukan)'}
                          </span>
                          <span className="font-mono text-[9px] text-amber-200/80">{sp.id}</span>
                        </div>
                        <div className="font-mono text-[10px] text-cyan-200">
                          {sp.stage} · {sp.attribute} · {sp.elements.join('/')}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[10px] text-slate-300">
                          {unlocked ? sp.description : 'Temui melalui Campaign, Evolution, atau DNA Fusion.'}
                        </p>
                        {unlocked && (
                          <div className="mt-1.5 font-mono text-[9px] font-bold text-amber-200">
                            HP {sp.baseStats.hp} · ATK {sp.baseStats.atk} · DEF {sp.baseStats.def} · SPD{' '}
                            {sp.baseStats.spd}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: INDEXEDDB DATA VAULT */}
          {tab === 'save' && (
            <div className="mx-auto max-w-3xl space-y-4">
              <div className="game-panel flex flex-wrap items-center justify-between gap-3 p-5">
                <div>
                  <div className="text-xs font-black uppercase tracking-[0.16em] text-emerald-300">
                    IndexedDB Auto-Save Aktif (Schema v{save.saveVersion})
                  </div>
                  <div className="mt-1 font-mono text-xs text-slate-300">
                    Terakhir disimpan: {new Date(save.timestamp).toLocaleString()} · Cleared Nodes:{' '}
                    {save.playerProfile.campaignProgress.clearedNodes.length}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopySave()}
                    className="game-btn-cyan flex items-center gap-1.5 px-4 py-2 text-[11px] font-black uppercase tracking-wider cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSave}
                    className="game-btn-gold flex items-center gap-1.5 px-4 py-2 text-[11px] font-black uppercase tracking-wider cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" /> Export .json
                  </button>
                </div>
              </div>

              <div className="game-panel space-y-3 p-5">
                <label
                  htmlFor="save-import-box"
                  className="block text-xs font-black uppercase tracking-[0.16em] text-amber-200"
                >
                  Import Save Code (JSON Backup)
                </label>
                <textarea
                  id="save-import-box"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  rows={5}
                  placeholder='Tempel JSON hasil Export Save di sini ({"saveVersion": 1, ...})'
                  className="w-full rounded-xl border border-cyan-300/25 bg-slate-950/90 p-3 font-mono text-[11px] text-cyan-100 placeholder:text-slate-500 focus:border-amber-300 focus:outline-none"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={!importText.trim()}
                    onClick={() => void handleImport()}
                    className="game-btn-cyan flex items-center gap-1.5 px-5 py-2 text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-40"
                  >
                    <Upload className="h-3.5 w-3.5" /> Restore Save JSON
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleReset()}
                    className="flex items-center gap-1.5 rounded-full border border-rose-400/65 bg-rose-950/75 px-4 py-2 text-xs font-bold text-rose-200 hover:bg-rose-900/80 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{confirmReset ? 'Klik Lagi untuk Konfirmasi Reset!' : 'Reset Progress'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
