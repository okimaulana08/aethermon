import { BookOpen, Box, Coins, Compass, FlaskConical, Gem, Sparkles } from 'lucide-react';
import type { HubModalKind } from '../types/progression';

interface TopNavBarProps {
  bits: number;
  dataFragments: number;
  activeEncounterTitle: string | null;
  onOpenModal: (modal: HubModalKind) => void;
}

const NAV_ITEMS = [
  {
    id: 'campaign' as const,
    label: 'Map',
    sub: 'World',
    icon: Compass,
    socket: 'from-sky-400/45 via-cyan-500/35 to-blue-900/80 border-cyan-300/75 text-cyan-200 shadow-[0_0_10px_rgba(56,189,248,0.45)]',
    hover: 'hover:border-cyan-300/90 hover:shadow-[0_4px_18px_rgba(56,189,248,0.35)]',
    labelCls: 'text-cyan-50',
  },
  {
    id: 'lab' as const,
    label: 'Lab',
    sub: 'Evolve',
    icon: FlaskConical,
    socket: 'from-amber-400/45 via-orange-500/35 to-amber-950/80 border-amber-300/75 text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.45)]',
    hover: 'hover:border-amber-300/95 hover:shadow-[0_4px_18px_rgba(251,191,36,0.35)]',
    labelCls: 'text-amber-50',
  },
  {
    id: 'fusion' as const,
    label: 'Fusion',
    sub: 'Synchro',
    icon: Sparkles,
    socket: 'from-fuchsia-400/45 via-purple-500/35 to-purple-950/80 border-fuchsia-300/75 text-fuchsia-200 shadow-[0_0_10px_rgba(217,70,239,0.45)]',
    hover: 'hover:border-fuchsia-300/95 hover:shadow-[0_4px_18px_rgba(217,70,239,0.38)]',
    labelCls: 'text-fuchsia-50',
  },
  {
    id: 'hatchery' as const,
    label: 'Dex',
    sub: 'Codex',
    icon: BookOpen,
    socket: 'from-emerald-400/45 via-teal-500/35 to-emerald-950/80 border-emerald-300/75 text-emerald-200 shadow-[0_0_10px_rgba(52,211,153,0.45)]',
    hover: 'hover:border-emerald-300/95 hover:shadow-[0_4px_18px_rgba(52,211,153,0.35)]',
    labelCls: 'text-emerald-50',
  },
  {
    id: 'showcase' as const,
    label: '3D View',
    sub: 'Inspect',
    icon: Box,
    socket: 'from-yellow-300/55 via-amber-500/45 to-amber-950/85 border-yellow-200/85 text-yellow-100 shadow-[0_0_12px_rgba(250,204,21,0.55)]',
    hover: 'hover:border-yellow-200 hover:shadow-[0_4px_20px_rgba(250,204,21,0.45)]',
    labelCls: 'text-amber-200',
  },
] as const;

/**
 * Fantasy Action-RPG Gaming Top Navigation Dock (Icon + Text Crests + Gilded Treasury Bar):
 * Cohesively styled with antique-gold beveled frames & luminous elemental gem sockets matching our HUD medallions.
 */
export function TopNavBar({
  bits,
  dataFragments,
  activeEncounterTitle,
  onOpenModal,
}: TopNavBarProps) {
  return (
    <div className="pointer-events-auto absolute left-0 top-0 flex flex-col items-start gap-1.5">
      {/* Compact Gaming RPG Icon + Text Crest Dock (2-row cluster under 2xl so it NEVER overlaps Boss Bar!) */}
      <div className="flex max-w-[292px] flex-wrap items-center gap-1 2xl:max-w-none 2xl:flex-nowrap">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isFeatured = item.id === 'showcase';
          return (
            <button
              key={item.id}
              type="button"
              title={`${item.label} — ${item.sub}`}
              onClick={() => onOpenModal(item.id)}
              className={`group relative flex items-center gap-1.5 overflow-hidden rounded-lg border px-1.5 py-1 text-left backdrop-blur-md cursor-pointer transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 ${
                isFeatured
                  ? 'border-amber-300/75 bg-gradient-to-b from-[#2b2112]/90 via-[#1a1510]/92 to-[#100d0a]/95 shadow-[0_3px_12px_rgba(245,158,11,0.28)]'
                  : 'border-amber-300/40 bg-gradient-to-b from-[#1a2235]/88 via-[#101625]/92 to-[#090d16]/95 shadow-[0_3px_12px_rgba(0,0,0,0.45)]'
              } ${item.hover}`}
            >
              {/* Subtle top gilded bevel catch-light */}
              <span className="pointer-events-none absolute inset-x-1.5 top-0 h-[1px] bg-gradient-to-r from-transparent via-amber-200/65 to-transparent" />

              {/* Elemental Gem Icon Socket */}
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border bg-gradient-to-br transition-transform duration-150 group-hover:scale-105 ${item.socket}`}
              >
                <Icon className="h-3.5 w-3.5 stroke-[2.3]" />
              </span>

              {/* Crisp RPG Gaming Title + Micro Subtitle */}
              <span className="hidden sm:flex flex-col leading-none pr-0.5">
                <span className={`text-[9.5px] font-black tracking-[0.08em] uppercase ${item.labelCls}`}>
                  {item.label}
                </span>
                <span className="mt-0.5 text-[6.5px] font-bold tracking-[0.14em] uppercase text-amber-200/60 group-hover:text-amber-200/90">
                  {item.sub}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Gilded Treasury Resource Bar (Bits + Aether Data + Active Quest Tag) */}
      <div className="relative flex items-center gap-2.5 overflow-hidden rounded-xl border border-amber-300/40 bg-gradient-to-r from-[#141a29]/90 via-[#111622]/88 to-[#171d2c]/90 px-3 py-1 shadow-[0_4px_16px_rgba(0,0,0,0.45)] backdrop-blur-md">
        <span className="pointer-events-none absolute inset-x-3 top-0 h-[1px] bg-gradient-to-r from-transparent via-amber-200/55 to-transparent" />

        <span className="flex items-center gap-1.5">
          <span className="flex h-4 w-4 items-center justify-center rounded-full border border-amber-300/70 bg-amber-500/25 text-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.4)]">
            <Coins className="h-2.5 w-2.5" />
          </span>
          <span className="font-mono text-[11px] font-black tracking-wide text-amber-200">
            {bits.toLocaleString()}
          </span>
        </span>

        <span className="text-[8px] text-amber-300/45">◆</span>

        <span className="flex items-center gap-1.5">
          <span className="flex h-4 w-4 items-center justify-center rounded-full border border-cyan-300/70 bg-cyan-500/25 text-cyan-200 shadow-[0_0_8px_rgba(56,189,248,0.4)]">
            <Gem className="h-2.5 w-2.5" />
          </span>
          <span className="font-mono text-[11px] font-black tracking-wide text-cyan-200">
            {dataFragments}
            <span className="ml-1 text-[8.5px] font-bold uppercase tracking-widest text-cyan-300/75">
              Data
            </span>
          </span>
        </span>

        {activeEncounterTitle && (
          <>
            <span className="hidden md:inline text-[8px] text-amber-300/45">◆</span>
            <span className="hidden md:inline max-w-[140px] truncate text-[10px] font-extrabold tracking-wider uppercase text-fuchsia-200">
              {activeEncounterTitle}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
