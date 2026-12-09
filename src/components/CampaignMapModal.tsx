import {
  CheckCircle2, Coins, Crown, Flame, Gift, Lock, Shield, Skull, Sparkles, Swords, X, Zap,
} from 'lucide-react';
import { useState } from 'react';
import { CAMPAIGN_SECTORS, computeEffectiveStats, isNodeUnlocked, isSectorUnlocked } from '../data/campaign.db';
import { getMonsterSpecies } from '../data/monsters.db';
import { useGameStore } from '../store/useGameStore';
import type { SectorId } from '../types/arena';
import type { ActiveEncounterSpec, CampaignNodeDef } from '../types/progression';
import { MonsterPortraitArt } from './gameArt';

interface CampaignMapModalProps {
  onClose: () => void;
  onDeployEncounter: (encounter: ActiveEncounterSpec) => void;
  onOpenLab: () => void;
}

/** Normalized (x%, y%) pin coordinates mapped onto the 5-tier sky-island route network. */
const NODE_POSITIONS: Record<string, { x: number; y: number }> = {
  '1': { x: 11, y: 54 },
  '2': { x: 31, y: 46 },
  '3left': { x: 52, y: 24 },
  '3right': { x: 52, y: 74 },
  '4': { x: 72, y: 48 },
  '5': { x: 89, y: 42 },
};

const ROUTE_EDGES: ReadonlyArray<[string, string]> = [
  ['1', '2'],
  ['2', '3left'],
  ['2', '3right'],
  ['3left', '4'],
  ['3right', '4'],
  ['4', '5'],
];

const SECTOR_THEME: Record<SectorId, { glow: string; badge: string; tint: string }> = {
  SEC_01: {
    glow: 'border-sky-300/80 bg-sky-500/25 text-white shadow-[0_0_24px_rgba(56,189,248,0.4)]',
    badge: 'text-sky-200',
    tint: 'from-sky-950/55 via-slate-950/30 to-slate-950/85',
  },
  SEC_02: {
    glow: 'border-orange-300/80 bg-orange-500/25 text-white shadow-[0_0_24px_rgba(251,146,60,0.4)]',
    badge: 'text-orange-200',
    tint: 'from-orange-950/60 via-slate-950/35 to-slate-950/88',
  },
  SEC_03: {
    glow: 'border-fuchsia-300/80 bg-fuchsia-500/25 text-white shadow-[0_0_24px_rgba(217,70,239,0.45)]',
    badge: 'text-fuchsia-200',
    tint: 'from-indigo-950/65 via-purple-950/40 to-slate-950/90',
  },
};

function getNodeKey(node: CampaignNodeDef): string {
  return `${node.tier}${node.branch ?? ''}`;
}

function renderPinGlyph(kind: CampaignNodeDef['kind']) {
  switch (kind) {
    case 'patrol':
      return <Swords className="h-5 w-5" />;
    case 'cache':
      return <Gift className="h-5 w-5" />;
    case 'elite':
      return <Skull className="h-5 w-5" />;
    case 'gatekeeper':
      return <Shield className="h-5 w-5" />;
    case 'boss':
      return <Crown className="h-6 w-6" />;
  }
}

export function CampaignMapModal({ onClose, onDeployEncounter, onOpenLab }: CampaignMapModalProps) {
  const save = useGameStore((s) => s.save);
  const deployCampaignNode = useGameStore((s) => s.deployCampaignNode);
  const claimCacheNode = useGameStore((s) => s.claimCacheNode);
  const getLeadMonster = useGameStore((s) => s.getLeadMonster);

  const cleared = save.playerProfile.campaignProgress.clearedNodes;
  const [selectedSectorId, setSelectedSectorId] = useState<SectorId>(
    save.playerProfile.campaignProgress.currentSector,
  );
  const sector = CAMPAIGN_SECTORS.find((s) => s.id === selectedSectorId) ?? CAMPAIGN_SECTORS[0];

  const defaultSelectedNode =
    sector.nodes.find((n) => isNodeUnlocked(n, cleared) && !cleared.includes(n.id)) ?? sector.nodes[0];
  const [selectedNodeId, setSelectedNodeId] = useState<string>(defaultSelectedNode.id);
  const [feedback, setFeedback] = useState<string | null>(null);

  const selectedNode = sector.nodes.find((n) => n.id === selectedNodeId) ?? defaultSelectedNode;
  const selectedUnlocked = isNodeUnlocked(selectedNode, cleared);
  const selectedDone = cleared.includes(selectedNode.id);
  const selectedEnemy = selectedNode.enemySpeciesId ? getMonsterSpecies(selectedNode.enemySpeciesId) : null;

  const lead = getLeadMonster();
  const leadSpecies = getMonsterSpecies(lead.speciesId);
  const leadStats = computeEffectiveStats(lead, leadSpecies);
  const theme = SECTOR_THEME[sector.id];

  const handleSelectSector = (secId: SectorId) => {
    setSelectedSectorId(secId);
    const nextSec = CAMPAIGN_SECTORS.find((s) => s.id === secId) ?? CAMPAIGN_SECTORS[0];
    const nextNode =
      nextSec.nodes.find((n) => isNodeUnlocked(n, cleared) && !cleared.includes(n.id)) ?? nextSec.nodes[0];
    setSelectedNodeId(nextNode.id);
    setFeedback(null);
  };

  const handleAction = () => {
    if (selectedNode.kind === 'cache') {
      const res = claimCacheNode(selectedNode.id);
      setFeedback(res.message);
      return;
    }
    const res = deployCampaignNode(selectedNode.id);
    if (res.ok && res.encounter) onDeployEncounter(res.encounter);
    else setFeedback(res.message);
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex flex-col overflow-hidden bg-slate-950 animate-game-screen select-none">
      {/* Full-Screen Painted Sky-Archipelago World Map Backdrop */}
      <img
        src="/ui/bg_campaign_map.jpg"
        alt="Aethermon World Atlas"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-85"
      />
      <div className={`pointer-events-none absolute inset-0 bg-gradient-to-b ${theme.tint}`} />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,transparent_35%,rgba(3,7,18,0.82)_100%)]" />

      {/* Top Gilded Game Bar */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/20 bg-slate-950/60 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full border border-amber-300/70 bg-amber-400/20 shadow-[0_0_16px_rgba(251,191,36,0.4)]">
            <Crown className="h-4 w-4 text-amber-200" />
          </div>
          <div>
            <h2 className="game-title-glow text-sm font-black tracking-[0.22em] uppercase text-amber-100 sm:text-base">
              Aether World Atlas
            </h2>
            <p className="font-mono text-[10px] tracking-widest uppercase text-cyan-200/80">
              {sector.name} · {sector.subtitle}
            </p>
          </div>
        </div>

        {/* 3 Floating Sector Realm Medallions */}
        <div className="flex flex-wrap items-center gap-2">
          {CAMPAIGN_SECTORS.map((sec) => {
            const open = isSectorUnlocked(sec, cleared);
            const active = sec.id === sector.id;
            const secDone = sec.nodes.filter((n) => cleared.includes(n.id)).length;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => handleSelectSector(sec.id)}
                className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[11px] font-black tracking-wider uppercase transition cursor-pointer ${
                  active
                    ? SECTOR_THEME[sec.id].glow
                    : open
                      ? 'border-white/25 bg-slate-950/70 text-slate-200 hover:border-amber-200/60'
                      : 'border-white/10 bg-slate-950/55 text-slate-500'
                }`}
              >
                {!open ? (
                  <Lock className="h-3 w-3" />
                ) : sec.elementTheme === 'Fire' ? (
                  <Flame className="h-3.5 w-3.5 text-orange-300" />
                ) : sec.elementTheme === 'Thunder' ? (
                  <Zap className="h-3.5 w-3.5 text-sky-300" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-fuchsia-300" />
                )}
                <span>{sec.name}</span>
                <span className="font-mono text-[10px] opacity-80">
                  {secDone}/{sec.nodes.length}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-2 rounded-full border border-amber-200/35 bg-slate-950/75 px-3 py-1 font-mono text-xs md:flex">
            <span className="flex items-center gap-1 font-bold text-amber-200">
              <Coins className="h-3.5 w-3.5" /> {save.playerProfile.bits.toLocaleString()}
            </span>
            <span className="text-white/25">|</span>
            <span className="font-bold text-cyan-200">{save.playerProfile.dataFragments} Data</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Campaign Map"
            className="flex items-center gap-1.5 rounded-full border border-white/25 bg-slate-950/80 px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-white hover:border-amber-200 cursor-pointer transition"
          >
            <X className="h-3.5 w-3.5" />
            <span>Arena</span>
          </button>
        </div>
      </header>

      {/* Main Interactive Atlas Canvas + Right Briefing Panel */}
      <div className="relative z-10 flex flex-1 flex-col gap-4 overflow-y-auto p-4 lg:flex-row lg:overflow-hidden lg:p-6">
        {/* Interactive Illustrated Node Map Stage */}
        <div className="relative min-h-[340px] flex-1 overflow-hidden rounded-2xl border border-amber-200/25 bg-slate-950/30 shadow-[inset_0_0_60px_rgba(0,0,0,0.55)]">
          {!isSectorUnlocked(sector, cleared) && (
            <div className="absolute left-1/2 top-4 z-20 -translate-x-1/2 rounded-full border border-amber-300/60 bg-slate-950/90 px-4 py-1.5 text-xs font-bold text-amber-200 shadow-lg">
              <Lock className="mr-1.5 inline h-3.5 w-3.5" />
              Kalahkan Sector Boss sebelumnya untuk membuka {sector.name}
            </div>
          )}

          {/* Animated SVG Golden-Cyan Ley-Line Paths */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {ROUTE_EDGES.map(([fromKey, toKey]) => {
              const p1 = NODE_POSITIONS[fromKey];
              const p2 = NODE_POSITIONS[toKey];
              const fromNode = sector.nodes.find((n) => getNodeKey(n) === fromKey);
              const toNode = sector.nodes.find((n) => getNodeKey(n) === toKey);
              const activePath =
                fromNode && toNode && cleared.includes(fromNode.id) && isNodeUnlocked(toNode, cleared);
              return (
                <g key={`${fromKey}-${toKey}`}>
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={activePath ? 'rgba(253,224,71,0.35)' : 'rgba(148,163,184,0.22)'}
                    strokeWidth="0.9"
                  />
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={activePath ? '#fde047' : '#38bdf8'}
                    strokeWidth={activePath ? '0.55' : '0.35'}
                    strokeDasharray="2.4 2.2"
                    className={activePath ? 'animate-ley-pulse' : 'opacity-40'}
                  />
                </g>
              );
            })}
          </svg>

          {/* Floating Interactive Map Pins */}
          {sector.nodes.map((node) => {
            const coord = NODE_POSITIONS[getNodeKey(node)];
            const unlocked = isNodeUnlocked(node, cleared);
            const done = cleared.includes(node.id);
            const selected = node.id === selectedNode.id;
            const isBoss = node.kind === 'boss';

            return (
              <button
                key={node.id}
                type="button"
                onClick={() => {
                  setSelectedNodeId(node.id);
                  setFeedback(null);
                }}
                style={{ left: `${coord.x}%`, top: `${coord.y}%` }}
                className="group absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5 cursor-pointer"
              >
                <div
                  className={`relative flex items-center justify-center rounded-full border-2 transition-transform duration-200 ${
                    isBoss ? 'h-16 w-16' : 'h-13 w-13'
                  } ${selected ? 'scale-115' : 'group-hover:scale-108'} ${
                    done
                      ? 'border-emerald-300 bg-emerald-950/90 text-emerald-200 shadow-[0_0_24px_rgba(52,211,153,0.55)]'
                      : unlocked
                        ? isBoss
                          ? 'border-fuchsia-300 bg-gradient-to-br from-fuchsia-800 to-amber-600 text-white shadow-[0_0_32px_rgba(232,121,249,0.75)]'
                          : node.kind === 'cache'
                            ? 'border-emerald-300 bg-teal-950/90 text-emerald-200 shadow-[0_0_24px_rgba(45,212,191,0.5)]'
                            : 'border-amber-300 bg-slate-900/95 text-amber-200 shadow-[0_0_26px_rgba(251,191,36,0.55)]'
                        : 'border-slate-500/50 bg-slate-950/85 text-slate-500'
                  }`}
                >
                  {selected && (
                    <span className="pointer-events-none absolute -inset-2 rounded-full border-2 border-dashed border-amber-200/85 animate-holo-spin" />
                  )}
                  {unlocked ? renderPinGlyph(node.kind) : <Lock className="h-4 w-4" />}
                  {done && (
                    <CheckCircle2 className="absolute -right-1 -top-1 h-5 w-5 rounded-full bg-slate-950 text-emerald-400" />
                  )}
                </div>

                <div
                  className={`rounded-md border px-2 py-0.5 text-center backdrop-blur-md transition ${
                    selected
                      ? 'border-amber-300/80 bg-slate-950/95 text-amber-100'
                      : 'border-white/15 bg-slate-950/80 text-white/90'
                  }`}
                >
                  <div className="whitespace-nowrap text-[10px] font-black tracking-wide">
                    {node.title}
                  </div>
                  <div className="font-mono text-[8px] uppercase text-cyan-200/80">
                    Node {node.tier}
                    {node.branch === 'left' ? 'A · Cache' : node.branch === 'right' ? 'B · Elite' : ''}
                  </div>
                </div>
              </button>
            );
          })}

          {/* Bottom-Left Active Lead Banner inside Map */}
          <div className="absolute bottom-3 left-3 flex items-center gap-2.5 rounded-full border border-white/20 bg-slate-950/80 px-3 py-1.5 backdrop-blur-md">
            <MonsterPortraitArt species={leadSpecies} size="sm" />
            <div className="pr-2">
              <div className="text-[11px] font-black text-white">
                {leadSpecies.name} <span className="text-amber-300">Lv.{lead.level}</span>
              </div>
              <div className="font-mono text-[9px] text-cyan-200">
                HP {leadStats.hp} · ATK {leadStats.atk} · SPD {leadStats.spd}
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenLab}
              className="rounded-full border border-amber-300/60 bg-amber-400/20 px-2.5 py-1 text-[9px] font-black uppercase tracking-wider text-amber-200 hover:bg-amber-400/30 cursor-pointer"
            >
              Lab →
            </button>
          </div>
        </div>

        {/* Right Chamfered Tactical Mission Briefing Console */}
        <aside className="game-panel flex w-full shrink-0 flex-col justify-between gap-4 p-5 lg:w-88">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-amber-200/20 pb-2.5">
              <span className={`font-mono text-[10px] font-black tracking-[0.2em] uppercase ${theme.badge}`}>
                Node {selectedNode.tier}
                {selectedNode.branch ? (selectedNode.branch === 'left' ? 'A · Branch' : 'B · Branch') : ''} ·{' '}
                {selectedNode.kind}
              </span>
              {selectedDone ? (
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-mono text-[9px] font-bold text-emerald-300">
                  CLEARED ✓
                </span>
              ) : selectedUnlocked ? (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-mono text-[9px] font-bold text-amber-200">
                  AVAILABLE
                </span>
              ) : (
                <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[9px] text-slate-400">
                  LOCKED
                </span>
              )}
            </div>

            {/* Enemy Showcase or Data Cache Relic */}
            <div className="flex flex-col items-center rounded-xl border border-white/10 bg-slate-950/60 py-4 text-center">
              {selectedEnemy ? (
                <>
                  <MonsterPortraitArt species={selectedEnemy} size="lg" floating />
                  <h3 className="mt-2 text-lg font-black tracking-wide text-white">{selectedNode.title}</h3>
                  <p className="font-mono text-[11px] text-amber-200">
                    {selectedEnemy.name} · {selectedEnemy.stage} · Lv.{selectedNode.enemyLevel ?? 10}
                  </p>
                  <p className="mt-1 px-4 text-[11px] text-slate-300">{selectedNode.subtitle}</p>
                </>
              ) : (
                <>
                  <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-emerald-300/70 bg-emerald-500/20 shadow-[0_0_28px_rgba(52,211,153,0.4)] animate-float-slow">
                    <Gift className="h-9 w-9 text-emerald-200" />
                  </div>
                  <h3 className="mt-2.5 text-lg font-black text-white">{selectedNode.title}</h3>
                  <p className="mt-1 px-4 text-xs text-emerald-200">{selectedNode.subtitle}</p>
                </>
              )}
            </div>

            {/* Loot Rewards */}
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] font-black tracking-[0.18em] uppercase text-slate-400">
                Mission Rewards
              </div>
              <div className="flex flex-wrap gap-1.5 font-mono text-xs">
                {selectedNode.reward.bits > 0 && (
                  <span className="rounded-lg border border-amber-300/35 bg-amber-500/15 px-2.5 py-1 font-bold text-amber-200">
                    +{selectedNode.reward.bits} Bits
                  </span>
                )}
                {selectedNode.reward.dataFragments > 0 && (
                  <span className="rounded-lg border border-cyan-300/35 bg-cyan-500/15 px-2.5 py-1 font-bold text-cyan-200">
                    +{selectedNode.reward.dataFragments} Data
                  </span>
                )}
                {selectedNode.reward.exp > 0 && (
                  <span className="rounded-lg border border-emerald-300/35 bg-emerald-500/15 px-2.5 py-1 font-bold text-emerald-200">
                    +{selectedNode.reward.exp} EXP
                  </span>
                )}
                {selectedNode.reward.guaranteedCore && (
                  <span className="rounded-lg border border-fuchsia-300/55 bg-fuchsia-500/25 px-2.5 py-1 font-black uppercase text-fuchsia-100">
                    100% {selectedNode.reward.guaranteedCore}
                  </span>
                )}
              </div>
            </div>

            {feedback && (
              <div className="rounded-lg border border-emerald-300/50 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200">
                {feedback}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!selectedUnlocked}
            onClick={handleAction}
            className={`w-full py-3 text-xs font-black tracking-[0.18em] uppercase cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
              selectedNode.kind === 'cache' ? 'game-btn-cyan' : 'game-btn-gold'
            }`}
          >
            {!selectedUnlocked
              ? 'Node Terkunci'
              : selectedNode.kind === 'cache'
                ? selectedDone
                  ? 'Ambil Repair Cache (+10 Data)'
                  : 'Klaim Data Cache & Repair'
                : selectedDone
                  ? 'Deploy Ulang (Farm Reward)'
                  : 'Deploy ke Arena 3D'}
          </button>
        </aside>
      </div>
    </div>
  );
}
