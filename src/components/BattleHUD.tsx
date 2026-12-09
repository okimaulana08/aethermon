import {
  ArrowDown, ArrowUp, Camera, Crosshair, Dumbbell, Gamepad2, Lock, Moon, Mountain,
  RefreshCw, RotateCcw, Settings2, ShieldAlert, Sun, Sunset, Volume2, VolumeX, Wind, X, Zap,
} from 'lucide-react';
import { useState } from 'react';
import { getMonsterSpecies } from '../data/monsters.db';
import { getHotbarForSpecies } from '../data/skills.db';
import { BIOME_CONFIGS, SECTOR_ORDER } from '../engine/biomes';
import type { ArenaTelemetry, ElementType, SectorId } from '../types/arena';
import type { SkillGrade } from '../types/combat';
import type { BattleRewardSummary, HubModalKind } from '../types/progression';
import { CombatStatusOverlay } from './CombatStatusOverlay';
import { MonsterShowcaseBar } from './MonsterShowcaseBar';
import { TopNavBar } from './TopNavBar';
import { VirtualJoystick } from './VirtualJoystick';

interface BattleHUDProps {
  telemetry: ArenaTelemetry;
  bits: number;
  dataFragments: number;
  activeEncounterTitle: string | null;
  rewardSummary: BattleRewardSummary | null;
  onOpenModal: (modal: HubModalKind) => void;
  onSelectBiome: (sectorId: SectorId) => void;
  onToggleLockOn: () => void;
  onCycleCameraPreset: () => void;
  onTriggerDash: () => void;
  onCastSkill: (skillId: string) => void;
  onBeginSkillHold: (slot: number) => void;
  onReleaseSkillHold: () => void;
  onTriggerRewind: () => void;
  onWarpEvolve: (speciesId?: string) => void;
  onSelectOpponent: (speciesId: string) => void;
  onToggleGraphicsQuality: () => void;
  onCycleTimeOfDay: () => void;
  onRematch: () => void;
  onToggleTraining: () => void;
  onToggleTrainingDummy: () => void;
  onToggleMute: () => void;
  onVirtualStick: (x: number, y: number) => void;
  onVirtualVertical: (v: number) => void;
  onVirtualDash: (active: boolean) => void;
}

const DEMO_SPECIES = [
  { id: 'MON_002', label: 'Dracobit', elem: 'Fire' }, { id: 'MON_003A', label: 'Pyrodrake', elem: 'Fire' },
  { id: 'MON_003B', label: 'Magmadon', elem: 'Fire' }, { id: 'MON_003C', label: 'Ignisage', elem: 'Fire' },
  { id: 'MON_004', label: 'Ignisaur', elem: 'Fire' }, { id: 'MON_005', label: 'Sol-Kaiser', elem: 'Fire' },
  { id: 'MON_012', label: 'Voltfox', elem: 'Thunder' }, { id: 'MON_013A', label: 'Raikogarou', elem: 'Thunder' },
  { id: 'MON_013B', label: 'Volthound', elem: 'Thunder' }, { id: 'MON_013C', label: 'Kitsunevolt', elem: 'Thunder' },
  { id: 'MON_014', label: 'Thundergarm', elem: 'Thunder' }, { id: 'MON_015', label: 'Raijin-Fenrir', elem: 'Thunder' },
  { id: 'MON_022', label: 'Spectron', elem: 'Dark' }, { id: 'MON_023A', label: 'Voidreaper', elem: 'Dark' },
  { id: 'MON_023B', label: 'Aegisframe', elem: 'Dark' }, { id: 'MON_023C', label: 'Chronomancer', elem: 'Dark' },
  { id: 'MON_024', label: 'Omegawraith', elem: 'Dark' }, { id: 'MON_025', label: 'Abyss-Overlord', elem: 'Dark' },
] as const;

const GRADE_ROMAN: Record<SkillGrade, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };
const ELEMENT_MEDALLION_RING: Record<ElementType, { border: string; glow: string; stroke: string; badge: string }> = {
  Fire: { border: 'border-amber-300/80 hover:border-yellow-200', glow: 'shadow-[0_6px_22px_rgba(249,115,22,0.45)]', stroke: '#fb923c', badge: 'bg-orange-600/95 text-amber-100 border-amber-200/80' },
  Thunder: { border: 'border-cyan-300/80 hover:border-sky-100', glow: 'shadow-[0_6px_22px_rgba(56,189,248,0.45)]', stroke: '#38bdf8', badge: 'bg-sky-600/95 text-cyan-50 border-cyan-200/80' },
  Dark: { border: 'border-fuchsia-300/80 hover:border-purple-200', glow: 'shadow-[0_6px_22px_rgba(192,132,252,0.45)]', stroke: '#d946ef', badge: 'bg-purple-700/95 text-fuchsia-100 border-fuchsia-200/80' },
};

export function BattleHUD({
  telemetry, bits, dataFragments, activeEncounterTitle, rewardSummary,
  onOpenModal, onSelectBiome, onToggleLockOn, onCycleCameraPreset, onTriggerDash, onCastSkill, onBeginSkillHold, onReleaseSkillHold,
  onTriggerRewind, onWarpEvolve, onSelectOpponent, onToggleGraphicsQuality, onCycleTimeOfDay, onRematch, onToggleTraining, onToggleTrainingDummy, onToggleMute,
  onVirtualStick, onVirtualVertical, onVirtualDash,
}: BattleHUDProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { physics, combat } = telemetry;
  const boltCd = combat.cooldowns.SKL_001 ?? 0;
  const activeSpecies = getMonsterSpecies(telemetry.playerMonster.speciesId);
  const hotbar = getHotbarForSpecies(activeSpecies);
  const charging = combat.chargeSlot !== null && combat.chargeRatio > 0.02;
  const overcharged = combat.chargeRatio >= 0.9;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3 sm:p-5">
      {/* Top Row: Fantasy RPG Crest Dock Left + Boss Bar Center + Utility Icons Right */}
      <div className="relative flex w-full items-start justify-center">
        <TopNavBar
          bits={bits}
          dataFragments={dataFragments}
          activeEncounterTitle={activeEncounterTitle}
          onOpenModal={onOpenModal}
        />

        <div className="flex flex-col items-center gap-1.5 w-full max-w-md">
          <CombatStatusOverlay
            combat={combat}
            playerMonster={telemetry.playerMonster}
            enemyMonster={telemetry.targetMonster}
            rewardSummary={rewardSummary}
            onRematch={onRematch}
            onOpenCampaign={() => onOpenModal('campaign')}
          />

          {physics.rewinding && (
            <div className="flex items-center gap-1.5 rounded-full border border-violet-300/70 bg-violet-950/80 px-3.5 py-0.5 text-[10px] font-bold tracking-[0.14em] uppercase text-violet-100 backdrop-blur-md">
              <RotateCcw className="h-3 w-3 animate-spin text-violet-300" />
              <span>Chrono Rewind {Math.round(physics.rewindProgress * 100)}%</span>
            </div>
          )}

          {telemetry.forcefieldProximity > 0.2 && !physics.rewinding && (
            <div className="flex items-center gap-1 rounded-full border border-cyan-300/70 bg-cyan-950/70 px-3 py-0.5 text-[10px] font-bold tracking-wider uppercase text-cyan-200 backdrop-blur-md animate-pulse">
              <ShieldAlert className="h-3 w-3 text-cyan-300" />
              <span>Sanctuary Barrier</span>
            </div>
          )}
        </div>

        {/* Top-Right Utility Icons + Sandbox Drawer */}
        <div className="pointer-events-auto absolute right-0 top-0 flex flex-col items-end gap-2">
          <div className="flex items-center gap-1.5">
            {telemetry.gamepadName && (
              <div title={telemetry.gamepadName} className="flex h-8 w-8 items-center justify-center rounded-full border border-emerald-300/50 bg-slate-950/55 text-emerald-300 backdrop-blur-md">
                <Gamepad2 className="h-3.5 w-3.5" />
              </div>
            )}
            <button type="button" onClick={onCycleTimeOfDay} title={`Time of Day: ${telemetry.timeOfDay.toUpperCase()} — Click or [T] (Day / Sunset / Night)`} className="flex h-8 items-center gap-1 rounded-full border border-amber-300/45 bg-slate-950/65 px-2.5 text-[9px] font-black tracking-wider uppercase text-amber-100 hover:border-amber-200 hover:bg-amber-500/20 backdrop-blur-md cursor-pointer transition">
              {telemetry.timeOfDay === 'day' ? <Sun className="h-3.5 w-3.5 text-amber-300" /> : telemetry.timeOfDay === 'sunset' ? <Sunset className="h-3.5 w-3.5 text-orange-300" /> : <Moon className="h-3.5 w-3.5 text-indigo-300" />}
              <span className="hidden sm:inline">{telemetry.timeOfDay}</span>
            </button>
            <button type="button" onClick={onRematch} title="Reset Duel & Rewind Arena" className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-slate-950/55 text-amber-200 hover:border-amber-200/70 hover:bg-slate-900/80 backdrop-blur-md cursor-pointer transition">
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={onToggleMute} aria-label={telemetry.audioMuted ? 'Unmute Spatial Audio' : 'Mute Spatial Audio'} className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-slate-950/55 text-cyan-200 hover:border-cyan-300/70 hover:bg-slate-900/80 backdrop-blur-md cursor-pointer transition">
              {telemetry.audioMuted ? <VolumeX className="h-3.5 w-3.5 text-rose-400" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              title="Arena Biome, Roster & Telemetry"
              aria-label="Toggle Arena & Sandbox Menu"
              className={`flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur-md cursor-pointer transition ${
                drawerOpen ? 'border-amber-300 bg-amber-400/25 text-amber-200' : 'border-white/20 bg-slate-950/55 text-slate-200 hover:border-white/50'
              }`}
            >
              {drawerOpen ? <X className="h-3.5 w-3.5" /> : <Settings2 className="h-3.5 w-3.5" />}
            </button>
          </div>

          {drawerOpen && (
            <div className="flex w-72 flex-col gap-2.5 rounded-2xl border border-white/15 bg-slate-950/88 p-3 text-left shadow-2xl backdrop-blur-xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                <span className="text-[10px] font-black tracking-[0.16em] uppercase text-amber-200">Arena & Sandbox</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleGraphicsQuality}
                    title="Switch Graphics Quality: High (60 FPS) vs Ultra (Max DPR + 2K Shadows)"
                    className="rounded border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase text-emerald-200 hover:bg-emerald-500/30 cursor-pointer transition"
                  >
                    {telemetry.graphicsQuality}
                  </button>
                  <span className="font-mono text-[9px] text-emerald-300">{telemetry.fps} FPS</span>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-mono text-[9px] uppercase tracking-wider text-slate-400">Sector Biome</span>
                <div className="flex flex-wrap gap-1">
                  {SECTOR_ORDER.map((id) => {
                    const b = BIOME_CONFIGS[id];
                    const selected = telemetry.sectorId === id;
                    return (
                      <button key={id} type="button" onClick={() => onSelectBiome(id)} className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition cursor-pointer ${selected ? 'border-amber-300/80 bg-amber-400/20 text-white' : 'border-white/15 bg-slate-900/70 text-slate-300 hover:text-white'}`}>
                        <Mountain className="h-3 w-3 opacity-80" />
                        <span>{b.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-mono text-[9px] uppercase tracking-wider text-slate-400">Warp Species (18 3D)</span>
                <div className="flex flex-wrap gap-1">
                  {DEMO_SPECIES.map((item) => {
                    const active = telemetry.playerMonster.speciesId === item.id;
                    const elemBorder =
                      item.elem === 'Fire'
                        ? 'border-orange-400/25 hover:border-orange-300/60'
                        : item.elem === 'Thunder'
                          ? 'border-sky-400/25 hover:border-sky-300/60'
                          : 'border-fuchsia-400/30 hover:border-fuchsia-300/70 text-fuchsia-100';
                    return (
                      <button key={item.id} type="button" onClick={() => onWarpEvolve(item.id)} disabled={telemetry.playerMonster.dissolving || active} className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition cursor-pointer ${active ? 'border-cyan-300/80 bg-cyan-500/25 text-white' : `bg-slate-900/75 text-slate-200 hover:text-white disabled:opacity-50 ${elemBorder}`}`}>
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-mono text-[9px] uppercase tracking-wider text-slate-400">Opponent (VS Arena)</span>
                <select
                  aria-label="Select Arena Opponent"
                  value={telemetry.targetMonster.speciesId}
                  onChange={(e) => onSelectOpponent(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-slate-900/90 px-2 py-1 text-[10px] font-semibold text-white outline-none focus:border-fuchsia-400/70 cursor-pointer"
                >
                  {DEMO_SPECIES.map((item) => (
                    <option key={`opp_${item.id}`} value={item.id} className="bg-slate-950 text-white">
                      {item.label} ({item.elem})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-white/10 pt-1.5 font-mono text-[9px] text-slate-400">
                <span>Bricks: {physics.totalBlocks.toLocaleString()}</span>
                <span>Broken: {physics.brokenWelds}/{physics.totalWelds}</span>
                <span>ALT {telemetry.altitude.toFixed(0)}m</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row: Hero Medallion (Left) + Illustrated RPG Spell Medallions & Charge Gauge (Right) */}
      <div className="flex items-end justify-between gap-3">
        <div className="pointer-events-auto flex flex-col items-start gap-2.5">
          <div className="md:hidden">
            <VirtualJoystick onChange={onVirtualStick} />
          </div>
          <MonsterShowcaseBar
            monster={telemetry.playerMonster}
            combat={combat}
            synchroEnergy={physics.synchroEnergy}
            onWarpEvolve={() => onWarpEvolve()}
          />
          <div className="hidden lg:flex items-center gap-2 text-[10px] font-medium tracking-wide text-white/75 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
            <span>WASD Fly</span><span>·</span><span>Shift Dash</span><span>·</span>
            <span>[C] Cam</span><span>·</span><span>Hold 1–7 Burst</span><span>·</span><span>Tab Lock</span>
          </div>
        </div>

        {/* Bottom-Right: Live Hold-to-Charge Bar + 5 Real Illustrated Elemental Spell Medallions */}
        <div className="pointer-events-auto flex items-end gap-2.5">
          <div className="flex flex-col gap-1.5 sm:hidden">
            <button type="button" onPointerDown={() => onVirtualVertical(1)} onPointerUp={() => onVirtualVertical(0)} onPointerLeave={() => onVirtualVertical(0)} className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-slate-950/60 text-cyan-200 backdrop-blur-md" title="Ascend"><ArrowUp className="h-3.5 w-3.5" /></button>
            <button type="button" onPointerDown={() => onVirtualVertical(-1)} onPointerUp={() => onVirtualVertical(0)} onPointerLeave={() => onVirtualVertical(0)} className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-slate-950/60 text-cyan-200 backdrop-blur-md" title="Descend"><ArrowDown className="h-3.5 w-3.5" /></button>
            <button type="button" onPointerDown={() => { onTriggerDash(); onVirtualDash(true); }} onPointerUp={() => onVirtualDash(false)} onPointerLeave={() => onVirtualDash(false)} className="flex h-8 w-8 items-center justify-center rounded-full border border-sky-300/40 bg-sky-950/60 text-sky-200 backdrop-blur-md" title="Dash"><Wind className="h-3.5 w-3.5" /></button>
          </div>

          <div className="flex flex-col items-end gap-2">
            {/* Live Hold-to-Charge Power Bar */}
            {charging && (
              <div className="flex w-64 flex-col gap-1 rounded-xl border border-amber-200/70 bg-slate-950/85 px-3 py-1.5 shadow-[0_0_24px_rgba(251,191,36,0.45)] backdrop-blur-md">
                <div className="flex items-center justify-between text-[10px] font-black tracking-wider uppercase">
                  <span className={overcharged ? 'text-yellow-200 animate-pulse' : 'text-amber-200'}>
                    {overcharged ? 'MAX OVERCHARGE BURST!' : `Charging ${combat.chargeSkillName ?? ''}`}
                  </span>
                  <span className="font-mono text-white">{Math.round(combat.chargeRatio * 100)}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all duration-75 ${
                      overcharged ? 'bg-gradient-to-r from-amber-300 via-yellow-100 to-rose-400' : 'bg-gradient-to-r from-cyan-400 via-amber-400 to-orange-500'
                    }`}
                    style={{ width: `${Math.round(combat.chargeRatio * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Utility Mini-Pills: Element Grade, Training Sandbox, Bolt, Lock-On, Rewind */}
            <div className="flex items-center justify-end gap-1">
              <span className="hidden xl:inline-flex items-center gap-1 rounded-full border border-white/20 bg-slate-950/65 px-2 py-0.5 text-[9px] font-black tracking-wider uppercase text-amber-200 backdrop-blur-md">
                {activeSpecies.elements.join('/')} · G{GRADE_ROMAN[hotbar[0].skill.grade]}
              </span>
              <button
                type="button"
                onClick={onToggleTraining}
                title="Training Mode — Unlimited HP, Auto-Regen & 0.5s Cooldown"
                className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-black tracking-wider uppercase backdrop-blur-md cursor-pointer transition ${
                  combat.trainingMode
                    ? 'border-emerald-300 bg-emerald-500/30 text-emerald-100 shadow-[0_0_12px_rgba(16,185,129,0.5)]'
                    : 'border-white/20 bg-slate-950/60 text-slate-300 hover:border-emerald-300/60 hover:text-emerald-200'
                }`}
              >
                <Dumbbell className="h-3 w-3" />
                <span>{combat.trainingMode ? 'Training: ON' : 'Training'}</span>
              </button>
              {combat.trainingMode && (
                <button
                  type="button"
                  onClick={onToggleTrainingDummy}
                  title="Switch Training Enemy between Passive Dummy and Active AI"
                  className={`flex items-center rounded-full border px-2 py-0.5 text-[9px] font-black tracking-wider uppercase backdrop-blur-md cursor-pointer transition ${
                    combat.trainingDummyPassive
                      ? 'border-cyan-300/70 bg-cyan-500/20 text-cyan-100'
                      : 'border-rose-300/70 bg-rose-500/25 text-rose-100'
                  }`}
                >
                  <span>{combat.trainingDummyPassive ? 'Dummy' : 'AI Spar'}</span>
                </button>
              )}
              <button type="button" onClick={onTriggerDash} disabled={telemetry.dashCooldown > 0} title="Sonic Burst Dash [Shift]" className="flex items-center gap-1 rounded-full border border-cyan-300/60 bg-cyan-950/65 px-2 py-0.5 text-[9px] font-black tracking-wider uppercase text-cyan-100 hover:border-cyan-200 hover:bg-cyan-500/30 disabled:opacity-45 backdrop-blur-md cursor-pointer transition">
                <Wind className="h-3 w-3 text-cyan-300" />
                <span>{telemetry.dashCooldown > 0 ? `${telemetry.dashCooldown}s` : 'Dash'}</span>
              </button>
              <button type="button" onClick={() => onCastSkill('SKL_001')} disabled={boltCd > 0} title="Quick Bolt" className="flex items-center gap-1 rounded-full border border-amber-200/45 bg-slate-950/60 px-2 py-0.5 text-[9px] font-bold tracking-wider uppercase text-amber-100 hover:border-amber-200 hover:bg-amber-500/25 disabled:opacity-45 backdrop-blur-md cursor-pointer transition">
                <Zap className="h-3 w-3 text-amber-300" />
                <span>{boltCd > 0 ? `${boltCd}s` : 'Bolt'}</span>
              </button>
              <button type="button" onClick={onCycleCameraPreset} title="Cycle Camera Distance: Mid / Wide / Close [C] or Scroll" className="flex items-center gap-1 rounded-full border border-sky-300/45 bg-slate-950/60 px-2 py-0.5 text-[9px] font-bold tracking-wider uppercase text-sky-100 hover:border-sky-200 hover:bg-sky-500/20 backdrop-blur-md cursor-pointer transition">
                <Camera className="h-3 w-3 text-sky-300" />
                <span>Cam: {telemetry.cameraPreset}</span>
              </button>
              <button type="button" onClick={onToggleLockOn} title="Toggle Target Lock-On [Tab]" className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold tracking-wider uppercase backdrop-blur-md cursor-pointer transition ${telemetry.lockOnEnabled ? 'border-cyan-300/70 bg-cyan-500/20 text-cyan-100' : 'border-white/20 bg-slate-950/60 text-slate-300 hover:text-white'}`}>
                <Crosshair className="h-3 w-3" />
                <span>{telemetry.lockOnEnabled ? 'Lock' : 'Free Cam'}</span>
              </button>
              <button type="button" onClick={onTriggerRewind} disabled={physics.rewinding} title="Chrono Rewind [R]" className="flex items-center gap-1 rounded-full border border-violet-300/55 bg-slate-950/60 px-2 py-0.5 text-[9px] font-bold tracking-wider uppercase text-violet-200 hover:border-violet-200 hover:bg-violet-500/25 disabled:opacity-45 backdrop-blur-md cursor-pointer transition">
                <RotateCcw className="h-3 w-3" />
                <span>Rewind</span>
              </button>
            </div>

            {/* 7 Real Illustrated AAA RPG Skill Medallions with Ornate Antique Gold & Ivy Border */}
            <div className="flex items-center gap-2 sm:gap-2.5">
              {hotbar.map(({ slot, skill, unlocked, requiredStage }) => {
                const cd = combat.cooldowns[skill.id] ?? 0;
                const onCd = cd > 0;
                const isHoldingThis = combat.chargeSlot === slot;
                const cdFrac = onCd ? Math.min(1, cd / Math.max(0.5, skill.cooldownSec)) : 0;
                const r = 24;
                const circ = 2 * Math.PI * r;
                const style = ELEMENT_MEDALLION_RING[skill.element];

                return (
                  <button
                    key={`${slot}_${skill.id}`}
                    type="button"
                    onPointerDown={(e) => {
                      if (!unlocked || onCd || combat.phase !== 'active') return;
                      e.preventDefault();
                      onBeginSkillHold(slot);
                    }}
                    onPointerUp={() => { if (isHoldingThis || combat.chargeSlot === slot) onReleaseSkillHold(); }}
                    onPointerLeave={() => { if (isHoldingThis || combat.chargeSlot === slot) onReleaseSkillHold(); }}
                    onPointerCancel={() => { if (isHoldingThis || combat.chargeSlot === slot) onReleaseSkillHold(); }}
                    disabled={!unlocked || onCd || combat.phase !== 'active'}
                    title={unlocked ? `${skill.name} (Grade ${GRADE_ROMAN[skill.grade]}) — Tap or Hold [${skill.keyHint}]` : `Unlocks at ${requiredStage} Stage`}
                    className={`group relative flex h-14 w-14 sm:h-[62px] sm:w-[62px] xl:h-[68px] xl:w-[68px] items-center justify-center rounded-full bg-transparent transition select-none ${
                      unlocked ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
                    } ${isHoldingThis ? 'scale-110 brightness-125 drop-shadow-[0_0_16px_rgba(251,191,36,0.9)]' : onCd ? 'opacity-75' : unlocked ? 'hover:-translate-y-0.5 hover:brightness-110' : ''}`}
                  >
                    {/* Hover Skill Name + Grade Tooltip */}
                    <span className="pointer-events-none absolute -top-9 z-40 whitespace-nowrap rounded-full bg-slate-950/92 border border-amber-200/40 px-2.5 py-0.5 text-[9px] font-bold tracking-wider uppercase text-white opacity-0 transition group-hover:opacity-100">
                      {unlocked ? `${skill.shortLabel} · Hold` : `Unlock: ${requiredStage}`}
                    </span>

                    {/* Inner Recessed Circular Skill Artwork */}
                    <div className={`relative h-[74%] w-[74%] overflow-hidden rounded-full bg-slate-950 ${unlocked ? style.glow : ''}`}>
                      <img
                        src={skill.iconPath}
                        alt={skill.name}
                        draggable={false}
                        className={`h-full w-full object-cover scale-112 transition ${!unlocked ? 'grayscale brightness-40' : onCd ? 'brightness-45 saturate-50' : ''}`}
                      />
                      <div className="pointer-events-none absolute inset-0 rounded-full shadow-[inset_0_2px_7px_rgba(0,0,0,0.85)]" />
                    </div>

                    {/* Ornate Antique Engraved Gold & Emerald Ivy Medallion Frame Overlay */}
                    <img
                      src="/icons/ui/skill_medallion_frame.svg"
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className={`pointer-events-none absolute -inset-[8%] z-20 h-[116%] w-[116%] max-w-none select-none drop-shadow-[0_4px_9px_rgba(0,0,0,0.8)] ${!unlocked ? 'grayscale brightness-75' : ''}`}
                    />

                    {/* Locked Stage Overlay */}
                    {!unlocked && (
                      <div className="pointer-events-none absolute inset-[13%] z-10 flex flex-col items-center justify-center rounded-full bg-slate-950/60 text-slate-200">
                        <Lock className="h-3.5 w-3.5 text-amber-200" />
                        <span className="mt-0.5 text-[7px] font-black uppercase tracking-wider text-amber-100/90">
                          {requiredStage.slice(0, 5)}
                        </span>
                      </div>
                    )}

                    {/* Radial SVG Cooldown Sweep */}
                    {onCd && unlocked && (
                      <>
                        <svg className="pointer-events-none absolute inset-[13%] z-10 h-[74%] w-[74%] -rotate-90" viewBox="0 0 58 58">
                          <circle cx="29" cy="29" r={r} fill="rgba(5,8,18,0.5)" stroke={style.stroke} strokeWidth="4" strokeDasharray={circ} strokeDashoffset={circ * (1 - cdFrac)} />
                        </svg>
                        <span className="pointer-events-none absolute z-30 font-mono text-xs font-black text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.98)]">{cd}</span>
                      </>
                    )}

                    {/* Grade Crest Badge (Top-Right: I, II, III, IV) */}
                    {unlocked && (
                      <span className={`pointer-events-none absolute -top-0.5 -right-0.5 z-30 flex h-4 min-w-4 items-center justify-center rounded-full border px-1 font-mono text-[8px] font-black shadow ${style.badge}`}>
                        {GRADE_ROMAN[skill.grade]}
                      </span>
                    )}

                    {/* Keybind Diamond Crest (Bottom) */}
                    <span className="pointer-events-none absolute -bottom-1 z-30 flex h-4 min-w-4 items-center justify-center rounded-sm border border-amber-200/80 bg-slate-950/95 px-1 font-mono text-[8px] font-black text-amber-200 shadow">
                      {skill.keyHint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
