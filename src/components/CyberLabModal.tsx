import {
  ArrowDownCircle, ArrowUpCircle, Check, Coins, Cpu, Dumbbell, ShieldCheck, Sparkles, Star, X,
} from 'lucide-react';
import { useState } from 'react';
import { computeEffectiveStats, getExpForNextLevel, TRAINING_COST_BITS, TRAINING_GAINS } from '../data/campaign.db';
import { getMonsterSpecies } from '../data/monsters.db';
import { getSkillById } from '../data/skills.db';
import { useGameStore } from '../store/useGameStore';
import type { TrainableStatKey } from '../types/progression';
import { ArcaneHoloRing, MonsterPortraitArt } from './gameArt';

const STAT_META: ReadonlyArray<{ key: TrainableStatKey; label: string; cap: number; bar: string }> = [
  { key: 'hp', label: 'HP', cap: 2600, bar: 'from-emerald-400 to-teal-300' },
  { key: 'atk', label: 'ATK', cap: 550, bar: 'from-rose-500 to-amber-300' },
  { key: 'def', label: 'DEF', cap: 450, bar: 'from-sky-400 to-cyan-200' },
  { key: 'int', label: 'INT', cap: 550, bar: 'from-violet-500 to-fuchsia-300' },
  { key: 'spd', label: 'SPD', cap: 450, bar: 'from-amber-400 to-yellow-200' },
];

type LabTab = 'train' | 'evolve' | 'regress';

interface CyberLabModalProps {
  onClose: () => void;
  onSyncLeadToArena: (speciesId: string, effectiveHp: number) => void;
}

export function CyberLabModal({ onClose, onSyncLeadToArena }: CyberLabModalProps) {
  const save = useGameStore((s) => s.save);
  const setActiveLead = useGameStore((s) => s.setActiveLead);
  const trainMonsterStat = useGameStore((s) => s.trainMonsterStat);
  const evolveMonster = useGameStore((s) => s.evolveMonster);
  const deEvolveMonster = useGameStore((s) => s.deEvolveMonster);

  const [selectedUid, setSelectedUid] = useState<string>(save.activePartyUids[0] ?? save.roster[0].uid);
  const [labTab, setLabTab] = useState<LabTab>('train');
  const [selectedLockSkill, setSelectedLockSkill] = useState<string>('');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const selected = save.roster.find((m) => m.uid === selectedUid) ?? save.roster[0];
  const species = getMonsterSpecies(selected.speciesId);
  const effective = computeEffectiveStats(selected, species);
  const nextExp = getExpForNextLevel(selected.level);
  const isLead = save.activePartyUids[0] === selected.uid;
  const lockSkillId =
    selectedLockSkill && selected.skillPool.includes(selectedLockSkill)
      ? selectedLockSkill
      : selected.skillPool[selected.skillPool.length - 1] ?? 'SKL_001';

  const syncIfLead = (uid: string) => {
    const latest = useGameStore.getState();
    if (uid !== latest.save.activePartyUids[0]) return;
    const m = latest.save.roster.find((r) => r.uid === uid);
    if (!m) return;
    const sp = getMonsterSpecies(m.speciesId);
    onSyncLeadToArena(sp.id, computeEffectiveStats(m, sp).hp);
  };

  const handleSetLead = (uid: string) => {
    setActiveLead(uid);
    const m = useGameStore.getState().save.roster.find((r) => r.uid === uid);
    if (m) {
      const sp = getMonsterSpecies(m.speciesId);
      onSyncLeadToArena(sp.id, computeEffectiveStats(m, sp).hp);
      setNotice({ ok: true, text: `${sp.name} dipasang sebagai Active Lead di Arena 3D!` });
    }
  };

  const handleTrain = (stat: TrainableStatKey) => {
    const res = trainMonsterStat(selected.uid, stat);
    setNotice({ ok: res.ok, text: res.message });
    if (res.ok) syncIfLead(selected.uid);
  };

  const handleEvolve = (targetId: string) => {
    const res = evolveMonster(selected.uid, targetId);
    setNotice({ ok: res.ok, text: res.message });
    if (res.ok) syncIfLead(selected.uid);
  };

  const handleDeEvolve = () => {
    const res = deEvolveMonster(selected.uid, lockSkillId);
    setNotice({ ok: res.ok, text: res.message });
    if (res.ok) syncIfLead(selected.uid);
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex flex-col overflow-hidden bg-slate-950 animate-game-screen select-none">
      {/* Full-Screen Holographic Cyber Sanctuary Backdrop */}
      <img
        src="/ui/bg_cyber_lab.jpg"
        alt="Cyber Sanctuary Training Hall"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-85"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-slate-950/80 via-slate-950/25 to-slate-950/88" />

      {/* Top Gilded Game Header */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/20 bg-slate-950/60 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full border border-amber-300/70 bg-amber-500/20 shadow-[0_0_16px_rgba(251,191,36,0.4)]">
            <Cpu className="h-4 w-4 text-amber-200" />
          </div>
          <div>
            <h2 className="game-title-glow text-sm font-black tracking-[0.22em] uppercase text-amber-100 sm:text-base">
              Cyber Sanctuary Lab
            </h2>
            <p className="font-mono text-[10px] tracking-widest uppercase text-cyan-200/80">
              Cores · Fire {save.playerProfile.cores.fire} · Thunder {save.playerProfile.cores.thunder} · Dark{' '}
              {save.playerProfile.cores.dark} · Crest {save.playerProfile.cores.sovereignCrest}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5 rounded-full border border-amber-300/50 bg-slate-950/75 px-3.5 py-1 font-mono text-xs font-bold text-amber-200">
            <Coins className="h-3.5 w-3.5" />
            <span>{save.playerProfile.bits.toLocaleString()} Bits</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Cyber Lab"
            className="flex items-center gap-1.5 rounded-full border border-white/25 bg-slate-950/80 px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-white hover:border-amber-200 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            <span>Arena</span>
          </button>
        </div>
      </header>

      {/* Main 3-Column Anime Character Upgrade Stage */}
      <div className="relative z-10 flex flex-1 flex-col gap-4 overflow-y-auto p-4 lg:flex-row lg:overflow-hidden lg:p-6">
        {/* Left Vertical Character Switcher Rail (Genshin / Star Rail Style) */}
        <aside className="game-scroll flex shrink-0 gap-2 overflow-x-auto pb-1 lg:w-52 lg:flex-col lg:overflow-y-auto lg:pr-1">
          {save.roster.map((m) => {
            const sp = getMonsterSpecies(m.speciesId);
            const active = m.uid === selected.uid;
            const leadBadge = save.activePartyUids[0] === m.uid;
            return (
              <button
                key={m.uid}
                type="button"
                onClick={() => {
                  setSelectedUid(m.uid);
                  setNotice(null);
                }}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl border px-3 py-2 text-left backdrop-blur-md transition cursor-pointer ${
                  active
                    ? 'border-amber-300/85 bg-gradient-to-r from-amber-500/30 to-slate-950/85 shadow-[0_0_20px_rgba(251,191,36,0.3)]'
                    : 'border-white/15 bg-slate-950/65 hover:border-cyan-300/50'
                }`}
              >
                <MonsterPortraitArt species={sp} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1 text-xs font-black text-white">
                    <span className="truncate">{sp.name}</span>
                    {leadBadge && (
                      <span className="rounded bg-cyan-400/25 px-1 text-[8px] font-black text-cyan-200">
                        LEAD
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[10px] text-amber-200/85">
                    Lv.{m.level} · +{Math.round(m.aptitudeBonus * 100)}%
                  </div>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Center Hero Holographic Pedestal Stage */}
        <section className="relative flex min-h-[280px] flex-1 flex-col items-center justify-center text-center">
          <div className="relative flex items-center justify-center">
            <div className="absolute">
              <ArcaneHoloRing accentHex={species.palette.rim} sizeClass="h-64 w-64 sm:h-72 sm:w-72" />
            </div>
            <div className="relative z-10">
              <MonsterPortraitArt species={species} size="hero" floating />
            </div>
          </div>

          <div className="mt-4 flex flex-col items-center gap-1.5">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="rounded-full border border-amber-300/60 bg-slate-950/80 px-2.5 py-0.5 font-mono text-[10px] font-black uppercase text-amber-200">
                {species.stage}
              </span>
              <span className="rounded-full border border-cyan-300/50 bg-slate-950/80 px-2.5 py-0.5 font-mono text-[10px] font-bold text-cyan-200">
                {species.attribute} · {species.elements.join(' / ')}
              </span>
              <span className="rounded-full border border-fuchsia-300/55 bg-fuchsia-950/75 px-2.5 py-0.5 font-mono text-[10px] font-bold text-fuchsia-200">
                Aptitude +{Math.round(selected.aptitudeBonus * 100)}%
              </span>
            </div>

            <h3 className="game-title-glow text-2xl font-black tracking-[0.16em] uppercase text-white sm:text-3xl">
              {species.name}
            </h3>

            <div className="flex items-center gap-2.5 rounded-full border border-white/15 bg-slate-950/75 px-4 py-1 font-mono text-[11px] backdrop-blur-md">
              <span className="font-black text-amber-300">Lv.{selected.level}</span>
              <div className="h-2 w-32 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 via-sky-300 to-amber-300"
                  style={{ width: `${Math.min(100, (selected.exp / Math.max(1, nextExp)) * 100)}%` }}
                />
              </div>
              <span className="text-slate-300">
                {selected.exp}/{nextExp} EXP
              </span>
            </div>

            <div className="mt-2">
              {!isLead ? (
                <button
                  type="button"
                  onClick={() => handleSetLead(selected.uid)}
                  className="game-btn-cyan flex items-center gap-1.5 px-5 py-1.5 text-[11px] font-black tracking-widest uppercase cursor-pointer"
                >
                  <Star className="h-3.5 w-3.5" />
                  <span>Jadikan Active Lead</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/60 bg-emerald-950/75 px-4 py-1 text-[10px] font-black tracking-widest uppercase text-emerald-200">
                  <ShieldCheck className="h-3.5 w-3.5" /> Active Lead di Arena 3D
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Right Chamfered Upgrade Console (Training / Evolution / De-Evolution Tabs) */}
        <aside className="game-panel flex w-full shrink-0 flex-col overflow-hidden p-4 sm:p-5 lg:w-[410px]">
          {/* Game Mode Tab Ribbon */}
          <div className="mb-4 grid grid-cols-3 gap-1.5">
            {[
              { id: 'train' as const, label: 'Training', icon: Dumbbell },
              { id: 'evolve' as const, label: 'Evolution', icon: ArrowUpCircle },
              { id: 'regress' as const, label: 'De-Evolve', icon: ArrowDownCircle },
            ].map((t) => {
              const Icon = t.icon;
              const active = labTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setLabTab(t.id);
                    setNotice(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-[11px] font-black tracking-wider uppercase transition cursor-pointer ${
                    active
                      ? 'border-amber-300 bg-amber-400/25 text-white shadow-[0_0_16px_rgba(251,191,36,0.3)]'
                      : 'border-white/12 bg-slate-950/65 text-slate-300 hover:border-white/30'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {notice && (
            <div
              className={`mb-3 rounded-lg border px-3 py-2 text-xs font-semibold ${
                notice.ok
                  ? 'border-emerald-300/50 bg-emerald-500/15 text-emerald-200'
                  : 'border-rose-300/50 bg-rose-500/15 text-rose-200'
              }`}
            >
              {notice.text}
            </div>
          )}

          <div className="game-scroll flex-1 space-y-3 overflow-y-auto pr-1">
            {labTab === 'train' && (
              <>
                <div className="flex items-center justify-between font-mono text-[10px] uppercase text-slate-300">
                  <span>Cyber Stat Enhancement</span>
                  <span className="font-bold text-amber-200">{TRAINING_COST_BITS} Bits / Sesi</span>
                </div>
                {STAT_META.map((item) => {
                  const val = effective[item.key];
                  const pct = Math.min(100, (val / item.cap) * 100);
                  return (
                    <div
                      key={item.key}
                      className="rounded-xl border border-white/10 bg-slate-950/70 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs font-black text-white">{item.label}</span>
                          <span className="ml-2 font-mono text-sm font-black text-amber-200">{val}</span>
                          <span className="ml-1.5 font-mono text-[10px] text-emerald-300">
                            (+{selected.trainedStats[item.key]})
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={save.playerProfile.bits < TRAINING_COST_BITS}
                          onClick={() => handleTrain(item.key)}
                          className="game-btn-gold px-3.5 py-1 font-mono text-[10px] font-black uppercase cursor-pointer disabled:opacity-35"
                        >
                          +{TRAINING_GAINS[item.key]}
                        </button>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800/90">
                        <div
                          className={`h-full bg-gradient-to-r ${item.bar} transition-all duration-300`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </>
            )}

            {labTab === 'evolve' && (
              <div className="space-y-3">
                {species.evolvesTo.length === 0 ? (
                  <div className="rounded-xl border border-amber-200/25 bg-slate-950/70 p-4 text-center text-xs text-slate-300">
                    <strong>{species.name}</strong> sudah di puncak evolusi — atau siap digunakan di{' '}
                    <span className="text-fuchsia-300">DNA Fusion Chamber</span> jika Ultimate Lv.35+.
                  </div>
                ) : (
                  species.evolvesTo.map((req) => {
                    const nextSp = getMonsterSpecies(req.targetId);
                    const lvOk = selected.level >= req.minLevel;
                    const statOk = !req.minStat || effective[req.minStat.stat] >= req.minStat.value;
                    const coreOk = !req.requiredCore || save.playerProfile.cores[req.requiredCore] >= 1;
                    const canEvolve = lvOk && statOk && coreOk;

                    return (
                      <div
                        key={req.targetId}
                        className="rounded-xl border border-cyan-300/25 bg-slate-950/75 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center gap-3">
                          <MonsterPortraitArt species={nextSp} size="md" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-black text-white">{nextSp.name}</span>
                              <span className="font-mono text-[9px] font-bold uppercase text-cyan-300">
                                {nextSp.stage}
                              </span>
                            </div>
                            <p className="line-clamp-2 text-[10px] text-slate-300">{nextSp.description}</p>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                          <span className={`rounded px-2 py-0.5 ${lvOk ? 'bg-emerald-500/20 text-emerald-200' : 'bg-rose-500/20 text-rose-200'}`}>
                            Lv.{req.minLevel} {lvOk && <Check className="inline h-3 w-3" />}
                          </span>
                          {req.minStat && (
                            <span className={`rounded px-2 py-0.5 ${statOk ? 'bg-emerald-500/20 text-emerald-200' : 'bg-rose-500/20 text-rose-200'}`}>
                              {req.minStat.stat.toUpperCase()} ≥ {req.minStat.value} ({effective[req.minStat.stat]})
                            </span>
                          )}
                          {req.requiredCore && (
                            <span className={`rounded px-2 py-0.5 uppercase ${coreOk ? 'bg-emerald-500/20 text-emerald-200' : 'bg-rose-500/20 text-rose-200'}`}>
                              1x {req.requiredCore}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={!canEvolve}
                          onClick={() => handleEvolve(req.targetId)}
                          className="game-btn-cyan w-full py-2 text-[11px] font-black tracking-[0.16em] uppercase cursor-pointer disabled:opacity-35"
                        >
                          Digi-Evolve → {nextSp.name}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {labTab === 'regress' && (
              <div className="space-y-3">
                {!species.deEvolvesTo ? (
                  <div className="rounded-xl border border-white/12 bg-slate-950/70 p-4 text-center text-xs text-slate-300">
                    {species.name} berada di tahap paling awal (Seed) dan tidak dapat di-De-Evolve lagi.
                  </div>
                ) : (
                  <div className="rounded-xl border border-fuchsia-300/40 bg-fuchsia-950/30 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black uppercase tracking-wider text-fuchsia-200">
                        Regresi → {getMonsterSpecies(species.deEvolvesTo).name} Lv.1
                      </span>
                      <span className="rounded-full bg-fuchsia-500/25 px-2 py-0.5 font-mono text-[10px] font-black text-fuchsia-100">
                        +15% APTITUDE
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">
                      Mengembalikan {species.name} ke Lv.1 namun memberikan{' '}
                      <strong className="text-fuchsia-200">+15% bonus permanen</strong> pada semua stat dan mengunci 1
                      skill secara permanen!
                    </p>
                    <div className="space-y-1.5">
                      <span className="font-mono text-[10px] uppercase text-slate-400">
                        Pilih Skill yang Dikunci Permanen:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {selected.skillPool.map((sid) => {
                          const sk = getSkillById(sid);
                          const picked = lockSkillId === sid;
                          return (
                            <button
                              key={sid}
                              type="button"
                              onClick={() => setSelectedLockSkill(sid)}
                              className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                                picked
                                  ? 'border-fuchsia-300 bg-fuchsia-500/35 text-white'
                                  : 'border-white/15 bg-slate-950/75 text-slate-300'
                              }`}
                            >
                              {sk.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleDeEvolve}
                      className="game-btn-gold flex w-full items-center justify-center gap-1.5 py-2.5 text-xs font-black tracking-[0.15em] uppercase cursor-pointer"
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>Execute De-Evolution (+15%)</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
