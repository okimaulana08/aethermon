import {
  Camera,
  Eye,
  Flame,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sparkles,
  Swords,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getMonsterSpecies, MONSTER_SPECIES_LIST } from '../data/monsters.db';
import {
  MonsterShowcaseStage,
  type ShowcaseCameraPreset,
  type ShowcaseStateInfo,
} from '../engine/showcase/MonsterShowcaseStage';
import type { ElementType } from '../types/arena';
import { AVAILABLE_PORTRAIT_IDS, MonsterPortraitArt } from './gameArt';

interface MonsterShowcaseModalProps {
  initialSpeciesId: string;
  onClose: () => void;
  onDeploySpecies: (speciesId: string) => void;
}

type ElementFilter = 'All3D' | 'Fire' | 'Thunder' | 'Dark' | 'Fusion';

const INITIAL_STATE: ShowcaseStateInfo = {
  speciesId: 'MON_005',
  loading: true,
  source: 'glb',
  shadingMode: 'studio-pbr',
  poses: [],
  activePose: 'idle',
  paused: false,
  autoSpin: true,
  timeScale: 1.0,
  zoom: 1.0,
  panY: 0,
};

const ELEM_BADGE: Record<ElementType, string> = {
  Fire: 'border-amber-400/60 bg-orange-500/20 text-amber-200',
  Thunder: 'border-cyan-400/60 bg-sky-500/20 text-cyan-200',
  Dark: 'border-fuchsia-400/60 bg-purple-600/25 text-fuchsia-200',
};

export function MonsterShowcaseModal({
  initialSpeciesId,
  onClose,
  onDeploySpecies,
}: MonsterShowcaseModalProps) {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<MonsterShowcaseStage | null>(null);

  const [filter, setFilter] = useState<ElementFilter>('All3D');
  const [info, setInfo] = useState<ShowcaseStateInfo>({ ...INITIAL_STATE, speciesId: initialSpeciesId });

  const activeSpecies = getMonsterSpecies(info.speciesId);

  const filteredList = useMemo(() => {
    return MONSTER_SPECIES_LIST.filter((m) => {
      if (filter === 'All3D') return AVAILABLE_PORTRAIT_IDS.has(m.id);
      if (filter === 'Fusion') return Boolean(m.isFusion);
      return !m.isFusion && m.elements.includes(filter);
    });
  }, [filter]);

  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const stage = new MonsterShowcaseStage(el, (next) => setInfo(next));
    stageRef.current = stage;
    const startId = AVAILABLE_PORTRAIT_IDS.has(initialSpeciesId) ? initialSpeciesId : 'MON_005';
    void stage.init(startId);
    return () => {
      stageRef.current = null;
      stage.dispose();
    };
  }, [initialSpeciesId]);

  const handleSelectSpecies = (speciesId: string) => {
    void stageRef.current?.loadSpecies(speciesId);
  };

  const statMax = 2400;
  const stats = [
    { label: 'HP', val: activeSpecies.baseStats.hp, max: statMax, bar: 'from-emerald-400 to-teal-300' },
    { label: 'ATK', val: activeSpecies.baseStats.atk, max: 460, bar: 'from-rose-500 to-amber-400' },
    { label: 'DEF', val: activeSpecies.baseStats.def, max: 400, bar: 'from-sky-500 to-cyan-300' },
    { label: 'INT', val: activeSpecies.baseStats.int, max: 450, bar: 'from-violet-500 to-fuchsia-400' },
    { label: 'SPD', val: activeSpecies.baseStats.spd, max: 400, bar: 'from-amber-400 to-yellow-200' },
  ];

  const presets: Array<{ id: ShowcaseCameraPreset; label: string }> = [
    { id: 'front', label: 'Front' },
    { id: 'back', label: 'Back' },
    { id: 'left', label: 'Left' },
    { id: 'right', label: 'Right' },
    { id: 'closeup', label: 'Face' },
    { id: 'hero', label: 'Hero' },
  ];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/90 p-2 sm:p-4 backdrop-blur-xl">
      <div className="relative flex h-full w-full max-w-[1480px] flex-col overflow-hidden rounded-3xl border border-cyan-300/25 bg-[#060b18] shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
        {/* Top Studio Header */}
        <div className="flex items-center justify-between border-b border-white/10 bg-gradient-to-r from-slate-950 via-slate-900/90 to-slate-950 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-cyan-300/50 bg-cyan-500/15 text-cyan-200">
              <Eye className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-black tracking-[0.2em] uppercase text-white sm:text-base">
                3D Monster Showcase Studio
              </h2>
              <p className="text-[10px] font-medium tracking-wider uppercase text-slate-400">
                Drag 360° Rotate · Scroll Zoom · Inspect All Embedded Animations
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close 3D Showcase"
            className="flex items-center gap-1.5 rounded-full border border-white/20 bg-slate-900/80 px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-slate-200 hover:border-rose-400/70 hover:text-white cursor-pointer transition"
          >
            <X className="h-3.5 w-3.5" />
            <span>Close</span>
          </button>
        </div>

        {/* Main 3-Column Studio Body */}
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* Left Roster Rail */}
          <div className="flex max-h-44 flex-col border-b border-white/10 bg-slate-950/75 lg:max-h-none lg:w-64 lg:border-r lg:border-b-0">
            <div className="flex flex-wrap gap-1 border-b border-white/10 p-2.5">
              {(
                [
                  { id: 'All3D', label: `3D Ready (${AVAILABLE_PORTRAIT_IDS.size})` },
                  { id: 'Fire', label: 'Fire' },
                  { id: 'Thunder', label: 'Thunder' },
                  { id: 'Dark', label: 'Dark' },
                  { id: 'Fusion', label: 'Fusion' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-lg border px-2 py-1 text-[10px] font-black tracking-wider uppercase cursor-pointer transition ${
                    filter === tab.id
                      ? 'border-cyan-300/80 bg-cyan-500/25 text-white'
                      : 'border-white/10 bg-slate-900/60 text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-row gap-1.5 overflow-x-auto p-2.5 lg:flex-1 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden">
              {filteredList.map((m) => {
                const selected = m.id === activeSpecies.id;
                const has3d = AVAILABLE_PORTRAIT_IDS.has(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectSpecies(m.id)}
                    className={`flex shrink-0 items-center gap-2.5 rounded-xl border p-2 text-left cursor-pointer transition lg:w-full ${
                      selected
                        ? 'border-amber-300/90 bg-gradient-to-r from-amber-500/20 to-cyan-500/15 shadow-[0_0_18px_rgba(251,191,36,0.22)]'
                        : 'border-white/10 bg-slate-900/55 hover:border-white/30 hover:bg-slate-900/90'
                    }`}
                  >
                    <MonsterPortraitArt species={m} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-black tracking-wide text-white">{m.name}</span>
                        {has3d ? (
                          <span className="rounded bg-emerald-500/20 border border-emerald-400/50 px-1 text-[8px] font-black uppercase text-emerald-200">
                            3D
                          </span>
                        ) : (
                          <span className="rounded bg-slate-800 px-1 text-[8px] font-bold uppercase text-slate-400">
                            Soon
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-slate-400">
                        <span className="text-amber-200/90">{m.stage}</span>
                        <span>·</span>
                        <span>{m.elements.join('/')}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Center 3D Interactive WebGPU Turntable Viewport */}
          <div className="relative min-h-[300px] flex-1 overflow-hidden bg-[#070c1a]">
            <div ref={stageContainerRef} className="h-full w-full" />

            {/* Top-Left Active Monster Crest */}
            <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-1 sm:top-4 sm:left-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-black tracking-[0.14em] uppercase text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] sm:text-2xl">
                  {activeSpecies.name}
                </span>
                <span className="rounded-full border border-amber-300/60 bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-black tracking-widest uppercase text-amber-200 backdrop-blur-md">
                  {activeSpecies.stage}
                </span>
                {activeSpecies.elements.map((el) => (
                  <span
                    key={el}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-black uppercase backdrop-blur-md ${ELEM_BADGE[el]}`}
                  >
                    {el === 'Fire' ? <Flame className="h-2.5 w-2.5" /> : el === 'Thunder' ? <Zap className="h-2.5 w-2.5" /> : <Sparkles className="h-2.5 w-2.5" />}
                    {el}
                  </span>
                ))}
              </div>
              <span className="font-mono text-[10px] uppercase tracking-wider text-cyan-200/80">
                {info.source === 'glb' ? `High-Res 3D GLB · ${info.poses.length} Animations` : 'Procedural Preview (3D GLB Upcoming)'}
              </span>
            </div>

            {/* Loading Overlay */}
            {info.loading && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/55 backdrop-blur-sm">
                <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
                <span className="text-xs font-bold tracking-widest uppercase text-cyan-100">
                  Loading 3D Model...
                </span>
              </div>
            )}

            {/* Bottom Floating Animation Pose & Playback Dock */}
            <div className="absolute right-3 bottom-3 left-3 flex flex-col items-center gap-2">
              <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-slate-950/80 px-3 py-2 shadow-2xl backdrop-blur-xl">
                {/* Embedded Animation Pose Buttons */}
                {info.poses.map((pose) => {
                  const active = info.activePose === pose.id;
                  return (
                    <button
                      key={pose.id}
                      type="button"
                      onClick={() => stageRef.current?.playPose(pose.id)}
                      className={`rounded-full border px-3 py-1 text-[10px] font-black tracking-wider uppercase cursor-pointer transition ${
                        active
                          ? 'border-amber-300 bg-gradient-to-r from-amber-500/35 to-orange-500/35 text-amber-100 shadow-[0_0_12px_rgba(251,191,36,0.4)]'
                          : 'border-white/15 bg-slate-900/75 text-slate-300 hover:border-cyan-300/60 hover:text-white'
                      }`}
                    >
                      {pose.label}
                    </button>
                  );
                })}

                <div className="mx-1 h-4 w-px bg-white/15" />

                {/* Pause / Freeze-Frame */}
                <button
                  type="button"
                  onClick={() => stageRef.current?.togglePause()}
                  title={info.paused ? 'Resume Animation' : 'Freeze-Frame Pose'}
                  className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase cursor-pointer transition ${
                    info.paused
                      ? 'border-amber-300 bg-amber-500/25 text-amber-100'
                      : 'border-white/15 bg-slate-900/75 text-slate-200 hover:border-white/40'
                  }`}
                >
                  {info.paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                  <span>{info.paused ? 'Play' : 'Freeze'}</span>
                </button>

                {/* Playback Speed (0.25x / 0.5x / 1x) */}
                {[0.25, 0.5, 1.0].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => stageRef.current?.setTimeScale(spd)}
                    className={`rounded-full border px-2 py-1 font-mono text-[10px] font-bold cursor-pointer transition ${
                      info.timeScale === spd
                        ? 'border-cyan-300 bg-cyan-500/25 text-cyan-100'
                        : 'border-white/10 bg-slate-900/70 text-slate-400 hover:text-white'
                    }`}
                  >
                    {spd}×
                  </button>
                ))}

                {/* Auto-Spin Turntable Toggle */}
                <button
                  type="button"
                  onClick={() => stageRef.current?.toggleAutoSpin()}
                  title="Toggle Auto-Spin Turntable"
                  className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase cursor-pointer transition ${
                    info.autoSpin
                      ? 'border-emerald-300/80 bg-emerald-500/25 text-emerald-100'
                      : 'border-white/15 bg-slate-900/75 text-slate-300 hover:text-white'
                  }`}
                >
                  <RotateCw className={`h-3 w-3 ${info.autoSpin ? 'animate-spin' : ''}`} />
                  <span>Spin</span>
                </button>

                {/* Studio PBR / Anime Cel Shading Toggle */}
                <button
                  type="button"
                  onClick={() => stageRef.current?.toggleShadingMode()}
                  title="Switch between High-Def Studio PBR and Anime Cel Shading"
                  className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase cursor-pointer transition ${
                    info.shadingMode === 'studio-pbr'
                      ? 'border-violet-300/80 bg-violet-500/25 text-violet-100'
                      : 'border-amber-300/80 bg-amber-500/25 text-amber-100'
                  }`}
                >
                  {info.shadingMode === 'studio-pbr' ? 'Studio PBR' : 'Anime Cel'}
                </button>
              </div>
            </div>
          </div>

          {/* Right Camera Controls & Monster Stats Inspector */}
          <div className="flex flex-col gap-3 border-t border-white/10 bg-slate-950/80 p-3.5 lg:w-72 lg:border-t-0 lg:border-l lg:overflow-y-auto">
            {/* Zoom Controls */}
            <div className="flex flex-col gap-1.5 rounded-2xl border border-white/10 bg-slate-900/55 p-3">
              <div className="flex items-center justify-between text-[10px] font-black tracking-wider uppercase text-cyan-200">
                <span className="flex items-center gap-1"><Camera className="h-3 w-3" /> Zoom & Framing</span>
                <span className="font-mono text-white">{Math.round((1 / info.zoom) * 100)}%</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => stageRef.current?.zoomBy(-0.18)}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/15 bg-slate-950/80 py-1.5 text-[10px] font-bold uppercase text-cyan-100 hover:border-cyan-300/70 cursor-pointer transition"
                >
                  <ZoomIn className="h-3.5 w-3.5" /> Zoom In
                </button>
                <button
                  type="button"
                  onClick={() => stageRef.current?.zoomBy(0.18)}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/15 bg-slate-950/80 py-1.5 text-[10px] font-bold uppercase text-slate-200 hover:border-white/50 cursor-pointer transition"
                >
                  <ZoomOut className="h-3.5 w-3.5" /> Zoom Out
                </button>
              </div>
              <input
                type="range"
                min={0.48}
                max={2.25}
                step={0.02}
                value={info.zoom}
                onChange={(e) => stageRef.current?.setZoom(Number(e.target.value))}
                aria-label="Camera Distance Zoom"
                className="w-full accent-cyan-400 cursor-pointer"
              />
              <div className="mt-1 flex items-center justify-between text-[9px] font-bold uppercase text-slate-400">
                <span>Height Focus</span>
                <button
                  type="button"
                  onClick={() => stageRef.current?.setPreset('front')}
                  className="flex items-center gap-1 text-amber-200 hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-2.5 w-2.5" /> Reset
                </button>
              </div>
              <input
                type="range"
                min={-0.35}
                max={0.45}
                step={0.02}
                value={info.panY}
                onChange={(e) => stageRef.current?.setPanY(Number(e.target.value))}
                aria-label="Vertical Camera Focus"
                className="w-full accent-amber-400 cursor-pointer"
              />
            </div>

            {/* Quick Camera Angle Presets */}
            <div className="flex flex-col gap-1.5 rounded-2xl border border-white/10 bg-slate-900/55 p-3">
              <span className="text-[10px] font-black tracking-wider uppercase text-amber-200">Camera Angles</span>
              <div className="grid grid-cols-3 gap-1.5">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => stageRef.current?.setPreset(p.id)}
                    className="rounded-lg border border-white/12 bg-slate-950/75 py-1.5 text-[10px] font-bold uppercase text-slate-200 hover:border-amber-300/70 hover:text-amber-100 cursor-pointer transition"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Lore & Base Combat Stats */}
            <div className="flex flex-1 flex-col gap-2 rounded-2xl border border-white/10 bg-slate-900/55 p-3">
              <span className="text-[10px] font-black tracking-wider uppercase text-slate-300">Species Profile</span>
              <p className="text-[11px] leading-relaxed text-slate-300">{activeSpecies.description}</p>
              <div className="mt-1 flex flex-col gap-1.5">
                {stats.map((st) => (
                  <div key={st.label} className="flex flex-col gap-0.5">
                    <div className="flex justify-between font-mono text-[10px]">
                      <span className="font-bold text-slate-400">{st.label}</span>
                      <span className="font-bold text-white">{st.val}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full bg-gradient-to-r ${st.bar}`}
                        style={{ width: `${Math.min(100, Math.round((st.val / st.max) * 100))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Deploy to Arena CTA */}
            {AVAILABLE_PORTRAIT_IDS.has(activeSpecies.id) && (
              <button
                type="button"
                onClick={() => {
                  onDeploySpecies(activeSpecies.id);
                  onClose();
                }}
                className="flex items-center justify-center gap-2 rounded-xl border border-amber-200/70 bg-gradient-to-r from-amber-500 to-orange-500 py-2.5 text-xs font-black tracking-[0.15em] uppercase text-slate-950 shadow-lg hover:brightness-110 cursor-pointer transition"
              >
                <Swords className="h-4 w-4" />
                <span>Deploy to Arena</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
