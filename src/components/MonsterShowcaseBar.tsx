import { Flame, Sparkles, Zap } from 'lucide-react';
import { getMonsterSpecies } from '../data/monsters.db';
import type { CombatSnapshot } from '../types/combat';
import type { MonsterRenderInfo } from '../types/monster';
import { AVAILABLE_PORTRAIT_IDS } from './gameArt';

interface PlayerMedallionProps {
  monster: MonsterRenderInfo;
  combat: CombatSnapshot;
  synchroEnergy: number;
  onWarpEvolve: () => void;
}

/**
 * AAA Anime Action-RPG Circular Hero Medallion (Bottom-Left):
 * Circular portrait wrapped in a live SVG Synchro Ring Gauge (0-100%),
 * sleek slanted emerald HP bar, active status glyph, and gilded Warp crest button.
 */
export function MonsterShowcaseBar({
  monster,
  combat,
  synchroEnergy,
  onWarpEvolve,
}: PlayerMedallionProps) {
  const species = getMonsterSpecies(monster.speciesId);
  const hpPct = Math.max(0, Math.min(100, (combat.playerHp / Math.max(1, combat.playerMaxHp)) * 100));

  const ringRadius = 26;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - Math.max(0, Math.min(100, synchroEnergy)) / 100);
  const synchroFull = synchroEnergy >= 100;

  return (
    <div className="pointer-events-auto flex items-center gap-3 select-none">
      {/* Ornate Antique Gold & Ivy Hero Portrait Medallion with Live SVG Synchro Ring */}
      <div className="relative flex h-[70px] w-[70px] items-center justify-center shrink-0">
        <div className="relative flex h-[74%] w-[74%] items-center justify-center overflow-hidden rounded-full bg-slate-950/90 shadow-[inset_0_2px_8px_rgba(0,0,0,0.9)]">
          {species.iconPath && AVAILABLE_PORTRAIT_IDS.has(species.id) ? (
            <img
              src={species.iconPath}
              alt={monster.speciesName}
              className="relative z-10 h-11 w-11 rounded-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]"
            />
          ) : (
            <div className="relative z-10 flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/90 text-xs font-black text-amber-200">
              {monster.speciesName.slice(0, 2).toUpperCase()}
            </div>
          )}
        </div>

        {/* Live Synchro Energy Progress Ring tucked cleanly inside the gold bezel */}
        <svg className="pointer-events-none absolute inset-[10%] z-15 h-[80%] w-[80%] -rotate-90" viewBox="0 0 60 60">
          <circle
            cx="30"
            cy="30"
            r={ringRadius}
            fill="none"
            stroke={synchroFull ? '#fde047' : '#38bdf8'}
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeDasharray={ringCircumference}
            strokeDashoffset={ringOffset}
            className="transition-all duration-300"
          />
        </svg>

        {/* Matching Antique Engraved Gold & Ivy Frame */}
        <img
          src="/icons/ui/skill_medallion_frame.svg"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none absolute -inset-[8%] z-20 h-[116%] w-[116%] max-w-none select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)]"
        />

        <span
          className={`absolute -bottom-1 z-30 rounded-full border px-1.5 py-0.2 font-mono text-[8px] font-black tracking-wider shadow ${
            synchroFull
              ? 'border-amber-200 bg-amber-400 text-slate-950 shadow-[0_0_10px_#fde047]'
              : 'border-amber-300/75 bg-slate-950/95 text-amber-200'
          }`}
        >
          {synchroEnergy}%
        </span>
      </div>

      {/* Sleek Slanted Player HP Bar & Gilded Warp Crest */}
      <div className="flex flex-col gap-1 min-w-[168px]">
        <div className="flex items-center justify-between gap-2 drop-shadow-[0_2px_5px_rgba(0,0,0,0.85)]">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-black tracking-[0.14em] uppercase text-white">
              {monster.speciesName}
            </span>
            <span className="text-[9px] font-semibold tracking-widest uppercase text-amber-200/85">
              {monster.stage}
            </span>
          </div>

          {combat.playerStatus && (
            <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase text-orange-300">
              {combat.playerStatus === 'Burn' ? (
                <Flame className="h-2.5 w-2.5" />
              ) : (
                <Zap className="h-2.5 w-2.5" />
              )}
              {combat.playerStatus}
            </span>
          )}
        </div>

        {/* Gilded Beveled Antique-Gold Health Bar */}
        <div className="relative h-3 w-46 -skew-x-12 overflow-hidden rounded-sm border border-amber-300/75 bg-slate-950/80 shadow-[0_2px_12px_rgba(0,0,0,0.65),inset_0_1px_3px_rgba(0,0,0,0.85)]">
          <div
            className="h-full bg-gradient-to-r from-emerald-600 via-emerald-400 to-lime-300 transition-all duration-150"
            style={{ width: `${hpPct}%` }}
          />
          <div className="absolute inset-x-0 top-0 h-0.5 bg-amber-100/50" />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-bold text-white/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
            {combat.playerHp}
            <span className="text-white/55">/{combat.playerMaxHp}</span>
          </span>

          <button
            type="button"
            onClick={onWarpEvolve}
            disabled={monster.dissolving}
            title="Mid-Air Warp Evolve [V]"
            className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[9px] font-black tracking-[0.12em] uppercase transition cursor-pointer disabled:opacity-45 ${
              synchroFull
                ? 'border-amber-200 bg-gradient-to-r from-amber-400 to-yellow-200 text-slate-950 shadow-[0_0_12px_rgba(253,224,71,0.7)]'
                : 'border-amber-300/55 bg-slate-950/65 text-amber-200 hover:bg-amber-400/20 backdrop-blur-md'
            }`}
          >
            <Sparkles className="h-2.5 w-2.5" />
            <span>Warp [V]</span>
          </button>
        </div>
      </div>
    </div>
  );
}
