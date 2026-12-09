import { Flame, Map, RefreshCw, Skull, Sparkles, Trophy, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getMonsterSpecies } from '../data/monsters.db';
import type { CombatSnapshot, StatusEffectKind } from '../types/combat';
import type { MonsterRenderInfo } from '../types/monster';
import type { BattleRewardSummary } from '../types/progression';
import { AVAILABLE_PORTRAIT_IDS } from './gameArt';

interface CombatStatusOverlayProps {
  combat: CombatSnapshot;
  playerMonster: MonsterRenderInfo;
  enemyMonster: MonsterRenderInfo;
  rewardSummary?: BattleRewardSummary | null;
  onRematch: () => void;
  onOpenCampaign?: () => void;
}

function renderStatusGlyph(status: StatusEffectKind | null) {
  if (!status) return null;
  if (status === 'Burn') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-500/25 border border-orange-300/60 px-2 py-0.5 text-[9px] font-bold tracking-wider uppercase text-orange-200 backdrop-blur-sm">
        <Flame className="h-2.5 w-2.5" /> Burn
      </span>
    );
  }
  if (status === 'Shock') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-500/25 border border-sky-300/60 px-2 py-0.5 text-[9px] font-bold tracking-wider uppercase text-sky-200 backdrop-blur-sm">
        <Zap className="h-2.5 w-2.5" /> Shock
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 rounded-full bg-purple-500/25 border border-purple-300/60 px-2 py-0.5 text-[9px] font-bold tracking-wider uppercase text-purple-200 backdrop-blur-sm">
      <Sparkles className="h-2.5 w-2.5" /> Void
    </span>
  );
}

/**
 * AAA Anime Action-RPG Minimalist Boss Bar (Genshin / Granblue / Elden Ring inspired):
 * Zero heavy boxy containers — floats sleekly over the sky with gilded diamond ornaments,
 * 40% Desperation Warp marker, and smooth delayed white-gold damage-catchup trail.
 */
export function CombatStatusOverlay({
  combat,
  playerMonster,
  enemyMonster,
  rewardSummary,
  onRematch,
  onOpenCampaign,
}: CombatStatusOverlayProps) {
  const enemySpecies = getMonsterSpecies(enemyMonster.speciesId);
  const enemyIcon = AVAILABLE_PORTRAIT_IDS.has(enemySpecies.id) ? enemySpecies.iconPath : null;
  const enemyPct = Math.max(0, Math.min(100, (combat.enemyHp / Math.max(1, combat.enemyMaxHp)) * 100));
  const [trailPct, setTrailPct] = useState(enemyPct);

  useEffect(() => {
    if (enemyPct >= trailPct) {
      setTrailPct(enemyPct);
      return;
    }
    const timer = window.setTimeout(() => setTrailPct(enemyPct), 260);
    return () => window.clearTimeout(timer);
  }, [enemyPct, trailPct]);

  return (
    <>
      <div className="pointer-events-none flex flex-col items-center gap-1.5 w-full max-w-md px-2">
        {/* Floating Boss Title Row (No bulky box border!) */}
        <div className="flex w-full items-center justify-between gap-2 px-1 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
          <div className="flex flex-wrap items-center gap-2">
            {enemyIcon ? (
              <div className="relative flex h-11 w-11 items-center justify-center shrink-0">
                <div className="h-[74%] w-[74%] overflow-hidden rounded-full bg-slate-950/90 shadow-[inset_0_2px_5px_rgba(0,0,0,0.85)]">
                  <img
                    src={enemyIcon}
                    alt={enemyMonster.speciesName}
                    className="h-full w-full object-contain p-0.5"
                  />
                </div>
                <img
                  src="/icons/ui/skill_medallion_frame.svg"
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="pointer-events-none absolute -inset-[8%] z-20 h-[116%] w-[116%] max-w-none select-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
                />
              </div>
            ) : (
              <span className="h-2 w-2 rotate-45 bg-amber-300 shadow-[0_0_8px_#fcd34d]" />
            )}
            <span className="text-sm font-black tracking-[0.18em] uppercase text-white">
              {enemyMonster.speciesName}
            </span>
            <span className="text-[10px] font-semibold tracking-widest uppercase text-amber-200/90">
              {enemyMonster.stage}
            </span>
            {combat.enemyWarped && (
              <span className="rounded-sm bg-fuchsia-500/35 border border-fuchsia-300/70 px-1.5 py-0.5 text-[9px] font-black tracking-widest uppercase text-fuchsia-100">
                WARPED
              </span>
            )}
            {renderStatusGlyph(combat.enemyStatus)}
          </div>

          <div className="flex items-center gap-2 font-mono text-[10px] font-bold text-white/90">
            <span>
              {combat.enemyHp}
              <span className="text-white/55">/{combat.enemyMaxHp}</span>
              {combat.trainingMode && <span className="ml-1 text-emerald-300">∞</span>}
            </span>
            <span className="hidden sm:inline text-[9px] tracking-wider uppercase text-cyan-200/85">
              {combat.trainingMode
                ? (combat.trainingDummyPassive ? 'TRAINING DUMMY' : 'TRAINING AI')
                : (combat.combatEngaged ? combat.enemyAiState.replace('_', ' ') : 'STANDBY')}
            </span>
          </div>
        </div>

        {/* Sleek Gilded Antique-Gold Tapered Boss HP Gauge with Delayed Damage Trail */}
        <div className="relative h-3 w-full overflow-hidden rounded-full border border-amber-300/75 bg-slate-950/75 shadow-[0_3px_14px_rgba(0,0,0,0.65),0_0_8px_rgba(245,158,11,0.22)] backdrop-blur-sm">
          {/* Delayed white-gold damage catch-up bar */}
          <div
            className="absolute inset-y-0 left-0 bg-amber-100/85 transition-all duration-500 ease-out"
            style={{ width: `${trailPct}%` }}
          />
          {/* Live crimson-amber health fill */}
          <div
            className="absolute inset-y-0 left-0 bg-gradient-to-r from-rose-700 via-rose-500 to-amber-400 transition-all duration-150"
            style={{ width: `${enemyPct}%` }}
          />
          {/* Subtle top specular sheen */}
          <div className="absolute inset-x-0 top-0 h-1 bg-white/25" />
          {/* 40% Desperation Warp Threshold Notch */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-fuchsia-200 shadow-[0_0_6px_#f0abfc]"
            style={{ left: '40%' }}
            title="40% Desperation Warp Threshold"
          />
        </div>

        {/* Live Training Sandbox DPS / Combo Meter */}
        {combat.trainingMode && (
          <div className="mt-0.5 flex items-center gap-2.5 rounded-full border border-emerald-300/60 bg-emerald-950/70 px-3 py-0.5 font-mono text-[10px] font-bold tracking-wider uppercase text-emerald-100 backdrop-blur-sm">
            <span className="text-emerald-300">TRAINING ∞ HP</span>
            <span className="text-white/30">·</span>
            <span>Last: <strong className="text-amber-200">{combat.lastHitDamage.toLocaleString()}</strong></span>
            <span className="text-white/30">·</span>
            <span>Combo: <strong className="text-cyan-200">{combat.comboDamage.toLocaleString()}</strong></span>
          </div>
        )}

        {/* Standby Exploration Hint (disappears immediately when player casts first spell) */}
        {!combat.trainingMode && !combat.combatEngaged && combat.phase === 'active' && (
          <div className="mt-0.5 rounded-full bg-slate-950/45 border border-white/15 px-3 py-0.5 text-[10px] font-semibold tracking-[0.14em] uppercase text-amber-100/90 backdrop-blur-sm drop-shadow">
            Arena Intact · Cast Any Spell [1–7] to Engage Duel
          </div>
        )}

        {/* Floating Minimalist Combat Callouts */}
        {combat.recentCallouts.length > 0 && (
          <div className="mt-0.5 flex flex-wrap justify-center gap-2">
            {combat.recentCallouts.map((c) => (
              <span
                key={c.id}
                className={`text-[11px] font-black tracking-[0.12em] uppercase drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] ${
                  c.tone === 'smash'
                    ? 'text-amber-300'
                    : c.tone === 'warp'
                      ? 'text-fuchsia-200'
                      : c.tone === 'evade'
                        ? 'text-emerald-300'
                        : 'text-white'
                }`}
              >
                {c.text}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Victory / Defeat Center Glass Crest Modal */}
      {combat.phase !== 'active' && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-slate-950/60 backdrop-blur-md">
          <div className="flex flex-col items-center gap-3.5 rounded-2xl border border-amber-200/35 bg-slate-950/85 px-10 py-7 text-center shadow-[0_20px_60px_rgba(0,0,0,0.7)]">
            {combat.phase === 'victory' ? (
              <Trophy className="h-11 w-11 text-amber-300 drop-shadow-[0_0_14px_rgba(252,211,77,0.65)]" />
            ) : (
              <Skull className="h-11 w-11 text-rose-400" />
            )}
            <h2 className="text-xl font-black tracking-[0.22em] uppercase text-white">
              {combat.phase === 'victory' ? 'Sanctuary Boss Vanquished' : `${playerMonster.speciesName} Fallen`}
            </h2>
            {rewardSummary && (
              <div className="flex flex-wrap justify-center gap-2 rounded-xl border border-amber-200/25 bg-slate-900/75 px-4 py-2 font-mono text-xs">
                <span className="text-amber-300 font-bold">+{rewardSummary.bitsEarned} Bits</span>
                {rewardSummary.dataEarned > 0 && (
                  <span className="text-cyan-300 font-bold">+{rewardSummary.dataEarned} Data</span>
                )}
                <span className="text-emerald-300 font-bold">+{rewardSummary.expEarned} EXP</span>
                {rewardSummary.coreEarned && (
                  <span className="text-fuchsia-300 font-bold uppercase">
                    +1 {rewardSummary.coreEarned} Core!
                  </span>
                )}
                {rewardSummary.leveledUpTo && (
                  <span className="text-yellow-200 font-black">LEVEL UP → Lv.{rewardSummary.leveledUpTo}!</span>
                )}
              </div>
            )}
            <p className="font-mono text-xs text-slate-300">
              Wall-Smashes: {combat.wallSmashCount} · Hit-Stops: {combat.hitStopCount} · AI Worker:{' '}
              {combat.workerReady ? '20Hz' : 'Init'}
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={onRematch}
                className="flex items-center gap-2 rounded-full border border-amber-200/70 bg-gradient-to-r from-amber-400 to-cyan-300 px-6 py-2.5 text-xs font-black uppercase tracking-[0.16em] text-slate-950 shadow-lg hover:brightness-110 cursor-pointer transition"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Rematch Duel</span>
              </button>
              {onOpenCampaign && (
                <button
                  type="button"
                  onClick={onOpenCampaign}
                  className="flex items-center gap-2 rounded-full border border-cyan-300/60 bg-slate-900/85 px-5 py-2.5 text-xs font-black uppercase tracking-[0.14em] text-cyan-200 hover:bg-cyan-500/20 cursor-pointer transition"
                >
                  <Map className="h-4 w-4" />
                  <span>Campaign Map</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
