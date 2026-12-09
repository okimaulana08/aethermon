import { Flame, Shield, Sparkles, Zap } from 'lucide-react';
import type { MonsterSpecies } from '../types/monster';

/** Species that already have approved transparent PNG portraits under `/public/icons/monsters/`. */
export const AVAILABLE_PORTRAIT_IDS = new Set<string>([
  'MON_002',
  'MON_003A',
  'MON_003B',
  'MON_003C',
  'MON_004',
  'MON_005',
  'MON_012',
  'MON_013A',
  'MON_013B',
  'MON_013C',
  'MON_014',
  'MON_015',
  'MON_022',
  'MON_023A',
  'MON_023B',
  'MON_023C',
  'MON_024',
  'MON_025',
]);

export function hasPortraitArt(speciesId: string): boolean {
  return AVAILABLE_PORTRAIT_IDS.has(speciesId);
}

/** Rotating sacred-geometry arcane summoning ring for Cyber Lab, Fusion Altar & Egg Incubators. */
export function ArcaneHoloRing({
  accentHex = '#38bdf8',
  sizeClass = 'h-60 w-60',
}: {
  accentHex?: string;
  sizeClass?: string;
}) {
  return (
    <div className={`pointer-events-none relative flex items-center justify-center ${sizeClass}`}>
      <svg
        viewBox="0 0 240 240"
        className="absolute inset-0 h-full w-full animate-holo-spin opacity-65"
        style={{ filter: `drop-shadow(0 0 12px ${accentHex})` }}
      >
        <circle cx="120" cy="120" r="110" fill="none" stroke={accentHex} strokeWidth="1.5" strokeDasharray="10 6" />
        <circle cx="120" cy="120" r="96" fill="none" stroke="#fde68a" strokeWidth="1" opacity="0.65" />
        <polygon
          points="120,16 210,172 30,172"
          fill="none"
          stroke={accentHex}
          strokeWidth="1.2"
          opacity="0.55"
        />
        <polygon
          points="120,224 210,68 30,68"
          fill="none"
          stroke="#fde68a"
          strokeWidth="1.2"
          opacity="0.45"
        />
      </svg>
      <svg
        viewBox="0 0 240 240"
        className="absolute inset-4 h-[calc(100%-2rem)] w-[calc(100%-2rem)] animate-holo-spin-reverse opacity-75"
      >
        <circle cx="120" cy="120" r="78" fill="none" stroke="#fef08a" strokeWidth="1.2" strokeDasharray="4 8" />
        <rect
          x="64"
          y="64"
          width="112"
          height="112"
          fill="none"
          stroke={accentHex}
          strokeWidth="1"
          transform="rotate(45 120 120)"
          opacity="0.6"
        />
      </svg>
    </div>
  );
}

/** Heroic character portrait or stylized elemental crest emblem (zero bland gray boxes or 404s). */
export function MonsterPortraitArt({
  species,
  size = 'md',
  floating = false,
}: {
  species: MonsterSpecies;
  size?: 'sm' | 'md' | 'lg' | 'hero';
  floating?: boolean;
}) {
  const hasArt = Boolean(species.iconPath && AVAILABLE_PORTRAIT_IDS.has(species.id));
  const dims =
    size === 'hero'
      ? 'h-52 w-52 sm:h-60 sm:w-60'
      : size === 'lg'
        ? 'h-28 w-28'
        : size === 'md'
          ? 'h-14 w-14'
          : 'h-10 w-10';

  if (hasArt && species.iconPath) {
    return (
      <img
        src={species.iconPath}
        alt={species.name}
        className={`${dims} object-contain select-none ${floating ? 'animate-float-slow' : ''}`}
        style={{ filter: `drop-shadow(0 10px 24px ${species.palette.rim}88)` }}
      />
    );
  }

  const primary = species.elements[0];
  const Icon = primary === 'Fire' ? Flame : primary === 'Thunder' ? Zap : species.isFusion ? Shield : Sparkles;
  const iconCls = size === 'hero' ? 'h-16 w-16' : size === 'lg' ? 'h-10 w-10' : size === 'md' ? 'h-6 w-6' : 'h-4 w-4';

  return (
    <div
      className={`relative flex ${dims} items-center justify-center rounded-full border-2 ${floating ? 'animate-float-slow' : ''}`}
      style={{
        borderColor: `${species.palette.rim}aa`,
        background: `radial-gradient(circle at 32% 28%, ${species.palette.accent}55, ${species.palette.primary}cc 58%, #070b18 100%)`,
        boxShadow: `0 0 28px ${species.palette.rim}55, inset 0 0 18px ${species.palette.accent}44`,
      }}
    >
      <div className="flex flex-col items-center gap-0.5 text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">
        <Icon className={iconCls} style={{ color: species.palette.eye }} />
        {size !== 'sm' && (
          <span className="font-mono text-[10px] font-black tracking-widest uppercase">
            {species.name.slice(0, 3)}
          </span>
        )}
      </div>
    </div>
  );
}
