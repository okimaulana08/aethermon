import { Atom, Check, Coins, Flame, Sparkles, X, Zap } from 'lucide-react';
import { useState } from 'react';
import { computeEffectiveStats } from '../data/campaign.db';
import { FUSION_RECIPES } from '../data/fusions.db';
import { getMonsterSpecies } from '../data/monsters.db';
import { getSkillById } from '../data/skills.db';
import { useGameStore } from '../store/useGameStore';
import { ArcaneHoloRing, MonsterPortraitArt } from './gameArt';

interface FusionChamberProps {
  onClose: () => void;
  onSyncLeadToArena: (speciesId: string, effectiveHp: number) => void;
}

export function FusionChamber({ onClose, onSyncLeadToArena }: FusionChamberProps) {
  const save = useGameStore((s) => s.save);
  const fuseMonsters = useGameStore((s) => s.fuseMonsters);

  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(FUSION_RECIPES[0].id);
  const [pickedSkills, setPickedSkills] = useState<string[]>([]);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const recipe = FUSION_RECIPES.find((r) => r.id === selectedRecipeId) ?? FUSION_RECIPES[0];
  const resultSp = getMonsterSpecies(recipe.resultSpeciesId);
  const parentASp = getMonsterSpecies(recipe.parentASpeciesId);
  const parentBSp = getMonsterSpecies(recipe.parentBSpeciesId);
  const sigSkill = getSkillById(recipe.signatureSkillId);

  const parentA =
    save.roster.find((m) => m.speciesId === recipe.parentASpeciesId && m.level >= recipe.minLevel) ?? null;
  const parentB =
    save.roster.find((m) => m.speciesId === recipe.parentBSpeciesId && m.level >= recipe.minLevel) ?? null;

  const combinedPool = [
    ...new Set([...(parentA?.skillPool ?? []), ...(parentB?.skillPool ?? [])]),
  ].filter((sid) => sid !== 'SKL_001' && sid !== recipe.signatureSkillId);

  const validPicked = pickedSkills.filter((id) => combinedPool.includes(id));
  const activePicked =
    validPicked.length > 0 ? validPicked.slice(0, recipe.maxInheritedSkills) : combinedPool.slice(0, 2);

  const toggleSkill = (sid: string) => {
    if (activePicked.includes(sid)) {
      setPickedSkills(activePicked.filter((id) => id !== sid));
    } else if (activePicked.length < recipe.maxInheritedSkills) {
      setPickedSkills([...activePicked, sid]);
    } else {
      setPickedSkills([activePicked[1], sid]);
    }
  };

  const canFuse = Boolean(parentA) && Boolean(parentB) && save.playerProfile.bits >= recipe.costBits;

  const inheritedBonus =
    parentA && parentB
      ? {
          hp: Math.round((parentA.trainedStats.hp + parentB.trainedStats.hp) * recipe.statInheritRatio),
          atk: Math.round((parentA.trainedStats.atk + parentB.trainedStats.atk) * recipe.statInheritRatio),
          def: Math.round((parentA.trainedStats.def + parentB.trainedStats.def) * recipe.statInheritRatio),
          int: Math.round((parentA.trainedStats.int + parentB.trainedStats.int) * recipe.statInheritRatio),
          spd: Math.round((parentA.trainedStats.spd + parentB.trainedStats.spd) * recipe.statInheritRatio),
        }
      : null;

  const handleFuse = () => {
    if (!parentA || !parentB) return;
    const res = fuseMonsters(recipe.id, parentA.uid, parentB.uid, activePicked);
    setNotice({ ok: res.ok, text: res.message });
    if (res.ok && res.createdUid) {
      const latest = useGameStore.getState();
      const created = latest.save.roster.find((m) => m.uid === res.createdUid);
      if (created) {
        const sp = getMonsterSpecies(created.speciesId);
        onSyncLeadToArena(sp.id, computeEffectiveStats(created, sp).hp);
      }
    }
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex flex-col overflow-hidden bg-slate-950 animate-game-screen select-none">
      {/* Full-Screen Cosmic DNA Jogress Altar Backdrop */}
      <img
        src="/ui/bg_fusion_chamber.jpg"
        alt="DNA Jogress Fusion Altar"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-85"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/20 to-slate-950/92" />

      {/* Top Gilded Ritual Header */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-fuchsia-300/25 bg-slate-950/60 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full border border-fuchsia-300/70 bg-fuchsia-500/25 shadow-[0_0_18px_rgba(217,70,239,0.5)]">
            <Atom className="h-4 w-4 text-fuchsia-200" />
          </div>
          <div>
            <h2 className="game-title-glow text-sm font-black tracking-[0.22em] uppercase text-fuchsia-100 sm:text-base">
              DNA Jogress Fusion Altar
            </h2>
            <p className="font-mono text-[10px] tracking-widest uppercase text-amber-200/80">
              2x Ultimate Lv.35+ · 25% Stat Inheritance · Dual-Element Sovereign
            </p>
          </div>
        </div>

        {/* 3 Sovereign Recipe Selector Medallions */}
        <div className="flex flex-wrap items-center gap-2">
          {FUSION_RECIPES.map((r) => {
            const sp = getMonsterSpecies(r.resultSpeciesId);
            const active = r.id === recipe.id;
            const ready =
              save.roster.some((m) => m.speciesId === r.parentASpeciesId && m.level >= r.minLevel) &&
              save.roster.some((m) => m.speciesId === r.parentBSpeciesId && m.level >= r.minLevel);
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setSelectedRecipeId(r.id);
                  setPickedSkills([]);
                  setNotice(null);
                }}
                className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[11px] font-black tracking-wider uppercase transition cursor-pointer ${
                  active
                    ? 'border-fuchsia-300 bg-fuchsia-500/30 text-white shadow-[0_0_22px_rgba(232,121,249,0.45)]'
                    : 'border-white/20 bg-slate-950/70 text-slate-300 hover:border-fuchsia-300/50'
                }`}
              >
                <span>{sp.name}</span>
                {ready && (
                  <span className="rounded-full bg-emerald-400 px-1.5 py-0.2 font-mono text-[8px] font-black text-slate-950">
                    READY
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5 rounded-full border border-amber-300/45 bg-slate-950/75 px-3 py-1 font-mono text-xs font-bold text-amber-200">
            <Coins className="h-3.5 w-3.5" />
            <span>{save.playerProfile.bits.toLocaleString()} Bits</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Fusion Chamber"
            className="flex items-center gap-1.5 rounded-full border border-white/25 bg-slate-950/80 px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-white hover:border-amber-200 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            <span>Arena</span>
          </button>
        </div>
      </header>

      {/* Center Twin-Helix Summoning Stage */}
      <div className="relative z-10 flex flex-1 flex-col justify-between gap-4 overflow-y-auto p-4 sm:p-6">
        {notice && (
          <div
            className={`mx-auto w-full max-w-xl rounded-full border px-4 py-1.5 text-center text-xs font-bold backdrop-blur-md ${
              notice.ok
                ? 'border-emerald-300/60 bg-emerald-950/80 text-emerald-200'
                : 'border-rose-300/60 bg-rose-950/80 text-rose-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Three-Pedestal Converging Altar */}
        <div className="my-auto grid grid-cols-1 items-center gap-6 md:grid-cols-3">
          {/* Left DNA Vessel */}
          <div className="flex flex-col items-center text-center">
            <div className="relative flex items-center justify-center">
              <div className="absolute">
                <ArcaneHoloRing accentHex="#fb923c" sizeClass="h-44 w-44" />
              </div>
              <div className={`relative z-10 ${parentA ? '' : 'opacity-45 grayscale'}`}>
                <MonsterPortraitArt species={parentASp} size="lg" floating={Boolean(parentA)} />
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-orange-300/40 bg-slate-950/80 px-4 py-2 backdrop-blur-md">
              <div className="font-mono text-[9px] uppercase tracking-widest text-orange-300">
                DNA Induk A · Min Lv.{recipe.minLevel}
              </div>
              <div className="text-sm font-black text-white">{parentASp.name}</div>
              <div className="mt-0.5 font-mono text-[10px]">
                {parentA ? (
                  <span className="font-bold text-emerald-300">
                    ✓ SIAP ({parentA.uid} · Lv.{parentA.level})
                  </span>
                ) : (
                  <span className="text-rose-300">Belum tersedia di Roster</span>
                )}
              </div>
            </div>
          </div>

          {/* Center Sovereign Hybrid Core */}
          <div className="flex flex-col items-center text-center">
            <div className="relative flex items-center justify-center">
              <div className="absolute">
                <ArcaneHoloRing accentHex="#fde047" sizeClass="h-60 w-60" />
              </div>
              <div className="relative z-10">
                <MonsterPortraitArt species={resultSp} size="hero" floating />
              </div>
            </div>
            <div className="mt-3 flex flex-col items-center gap-1">
              <span className="rounded-full border border-amber-300/70 bg-amber-500/20 px-3 py-0.5 font-mono text-[10px] font-black tracking-widest uppercase text-amber-200">
                Sovereign Hybrid · {resultSp.elements.join(' + ')}
              </span>
              <h3 className="game-title-glow text-2xl font-black tracking-[0.14em] uppercase text-white">
                {resultSp.name}
              </h3>
              <p className="max-w-sm text-xs text-slate-200 drop-shadow">{recipe.lore}</p>
              <div className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-amber-300/50 bg-slate-950/85 px-3 py-1 font-mono text-[11px] font-bold text-amber-200">
                {sigSkill.element === 'Fire' ? (
                  <Flame className="h-3.5 w-3.5 text-orange-300" />
                ) : sigSkill.element === 'Thunder' ? (
                  <Zap className="h-3.5 w-3.5 text-sky-300" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-fuchsia-300" />
                )}
                <span>Signature: {sigSkill.name}</span>
                <span className="text-cyan-300">· PWR {sigSkill.power}</span>
              </div>
            </div>
          </div>

          {/* Right DNA Vessel */}
          <div className="flex flex-col items-center text-center">
            <div className="relative flex items-center justify-center">
              <div className="absolute">
                <ArcaneHoloRing accentHex="#c084fc" sizeClass="h-44 w-44" />
              </div>
              <div className={`relative z-10 ${parentB ? '' : 'opacity-45 grayscale'}`}>
                <MonsterPortraitArt species={parentBSp} size="lg" floating={Boolean(parentB)} />
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-fuchsia-300/40 bg-slate-950/80 px-4 py-2 backdrop-blur-md">
              <div className="font-mono text-[9px] uppercase tracking-widest text-fuchsia-300">
                DNA Induk B · Min Lv.{recipe.minLevel}
              </div>
              <div className="text-sm font-black text-white">{parentBSp.name}</div>
              <div className="mt-0.5 font-mono text-[10px]">
                {parentB ? (
                  <span className="font-bold text-emerald-300">
                    ✓ SIAP ({parentB.uid} · Lv.{parentB.level})
                  </span>
                ) : (
                  <span className="text-rose-300">Belum tersedia di Roster</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Chamfered Ritual Console */}
        <footer className="game-panel-arcane mx-auto grid w-full max-w-5xl grid-cols-1 items-center gap-4 p-4 lg:grid-cols-12">
          {/* 25% Stat Inheritance Strip */}
          <div className="lg:col-span-4">
            <div className="mb-1.5 font-mono text-[10px] font-black tracking-widest uppercase text-cyan-200">
              Stat Base + 25% Warisan Induk
            </div>
            <div className="grid grid-cols-5 gap-1.5 text-center font-mono text-[10px]">
              {(['hp', 'atk', 'def', 'int', 'spd'] as const).map((k) => (
                <div key={k} className="rounded-lg border border-white/12 bg-slate-950/80 py-1.5">
                  <div className="text-[9px] uppercase text-slate-400">{k}</div>
                  <div className="text-xs font-black text-white">{resultSp.baseStats[k]}</div>
                  {inheritedBonus && (
                    <div className="text-[9px] font-bold text-emerald-300">+{inheritedBonus[k]}</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* 2 Inherited Skills Selector */}
          <div className="lg:col-span-5">
            <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] uppercase">
              <span className="font-black tracking-widest text-amber-200">
                Pilih {recipe.maxInheritedSkills} Skill Warisan
              </span>
              <span className="text-slate-300">
                {activePicked.length}/{recipe.maxInheritedSkills}
              </span>
            </div>
            {combinedPool.length === 0 ? (
              <p className="text-xs text-slate-400">Siapkan kedua induk Lv.35+ untuk memilih skill warisan.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {combinedPool.map((sid) => {
                  const sk = getSkillById(sid);
                  const selected = activePicked.includes(sid);
                  return (
                    <button
                      key={sid}
                      type="button"
                      onClick={() => toggleSkill(sid)}
                      className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                        selected
                          ? 'border-amber-300 bg-amber-400/25 text-white'
                          : 'border-white/15 bg-slate-950/75 text-slate-300 hover:border-white/35'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 text-amber-300" />}
                      <span>{sk.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Execute DNA Jogress Trigger */}
          <div className="flex justify-end lg:col-span-3">
            <button
              type="button"
              disabled={!canFuse}
              onClick={handleFuse}
              className="game-btn-gold flex w-full items-center justify-center gap-2 py-3 text-xs font-black tracking-[0.14em] uppercase cursor-pointer disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Atom className="h-4 w-4" />
              <span>Jogress ({recipe.costBits.toLocaleString()})</span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
