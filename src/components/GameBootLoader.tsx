import { Flame, MoonStar, Sparkles, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';

interface GameBootLoaderProps {
  ready: boolean;
}

const BOOT_STAGES = [
  'Awakening Aether Sanctuary...',
  'Raising Sky Islands & Emerald Forest...',
  'Summoning Elemental Sovereigns...',
  'Synchronizing Battle Arena...',
] as const;

const GAME_TIPS = [
  'Hold [1–7] to Supercharge Spells into Overdrive Bursts',
  'Press [Shift] for a Sonic Dash · [Space / E] Ascend · [Q] Descend',
  'Press [T] anytime to shift between Day, Golden Sunset & Moonlit Night',
  'Press [R] to unleash Chrono Rewind and restore shattered towers & trees',
] as const;

const FLOATING_MOTES = [
  { left: '12%', top: '24%', size: 6, delay: '0s', tone: 'bg-amber-300/75' },
  { left: '24%', top: '72%', size: 4, delay: '0.7s', tone: 'bg-cyan-300/75' },
  { left: '36%', top: '18%', size: 5, delay: '1.3s', tone: 'bg-amber-200/70' },
  { left: '68%', top: '22%', size: 6, delay: '0.4s', tone: 'bg-cyan-200/80' },
  { left: '82%', top: '34%', size: 5, delay: '1.1s', tone: 'bg-amber-300/80' },
  { left: '76%', top: '76%', size: 4, delay: '0.9s', tone: 'bg-fuchsia-300/70' },
  { left: '18%', top: '52%', size: 5, delay: '1.6s', tone: 'bg-emerald-300/65' },
  { left: '88%', top: '60%', size: 6, delay: '0.2s', tone: 'bg-amber-200/75' },
] as const;

/**
 * AAA Fantasy Action-RPG Boot & Loading Screen:
 * Replaces stark technical spinners with a glowing arcane crest, antique-gold progress bar,
 * immersive sanctuary stage prompts, gameplay tips, and a smooth cinematic fade into the live arena.
 */
export function GameBootLoader({ ready }: GameBootLoaderProps) {
  const [progress, setProgress] = useState(16);
  const [stageIdx, setStageIdx] = useState(0);
  const [tipIdx] = useState(() => Math.floor(Math.random() * GAME_TIPS.length));
  const [fading, setFading] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (ready) {
      setProgress(100);
      setStageIdx(BOOT_STAGES.length - 1);
      const tFade = window.setTimeout(() => setFading(true), 320);
      const tDone = window.setTimeout(() => setDismissed(true), 860);
      return () => {
        window.clearTimeout(tFade);
        window.clearTimeout(tDone);
      };
    }

    const tick = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 91) return prev;
        const step = prev < 45 ? 8 : prev < 75 ? 5 : 2;
        return Math.min(91, prev + step);
      });
      setStageIdx((prev) => (prev < BOOT_STAGES.length - 2 ? prev + 1 : prev));
    }, 280);
    return () => window.clearInterval(tick);
  }, [ready]);

  if (dismissed) return null;

  return (
    <div
      className={`fixed inset-0 z-30 flex flex-col items-center justify-between overflow-hidden px-6 py-10 transition-opacity duration-500 ${
        fading ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      style={{
        background:
          'radial-gradient(ellipse at 50% 34%, #153159 0%, #0b1830 48%, #050914 100%)',
      }}
    >
      {/* Ambient Arcane Magic Seal Watermark */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-20">
        <svg
          viewBox="0 0 400 400"
          className="h-[520px] w-[520px] animate-[spin_42s_linear_infinite] text-amber-300"
          fill="none"
        >
          <circle cx="200" cy="200" r="184" stroke="currentColor" strokeWidth="1.2" strokeDasharray="8 6" />
          <circle cx="200" cy="200" r="154" stroke="currentColor" strokeWidth="1.5" />
          <polygon points="200,26 350,286 50,286" stroke="currentColor" strokeWidth="1.2" opacity="0.65" />
          <polygon points="200,374 350,114 50,114" stroke="currentColor" strokeWidth="1.2" opacity="0.65" />
          <circle cx="200" cy="200" r="96" stroke="#38bdf8" strokeWidth="1.2" strokeDasharray="4 6" />
        </svg>
      </div>

      {/* Drifting Luminous Aether Motes */}
      <div className="pointer-events-none absolute inset-0">
        {FLOATING_MOTES.map((m, i) => (
          <span
            key={i}
            className={`absolute rounded-full blur-[1px] animate-pulse ${m.tone}`}
            style={{
              left: m.left,
              top: m.top,
              width: `${m.size}px`,
              height: `${m.size}px`,
              animationDelay: m.delay,
            }}
          />
        ))}
      </div>

      {/* Bottom Distant Mountain Horizon Silhouette Accent */}
      <svg
        viewBox="0 0 1440 200"
        preserveAspectRatio="none"
        className="pointer-events-none absolute bottom-0 left-0 h-40 w-full opacity-40"
      >
        <path
          d="M0,200 L0,132 L140,86 L285,128 L445,58 L610,122 L780,74 L940,118 L1120,48 L1295,108 L1440,72 L1440,200 Z"
          fill="#0a162b"
        />
        <path
          d="M0,200 L0,152 L210,108 L390,148 L560,96 L735,144 L925,88 L1130,136 L1320,92 L1440,124 L1440,200 Z"
          fill="#050b18"
        />
      </svg>

      {/* Top Edition Tag */}
      <div className="relative z-10 flex items-center gap-2 rounded-full border border-amber-300/30 bg-slate-950/55 px-4 py-1 text-[10px] font-black tracking-[0.26em] uppercase text-amber-200/90 backdrop-blur-md">
        <Sparkles className="h-3 w-3 text-amber-300" />
        <span>Aether Sanctuary Edition</span>
      </div>

      {/* Center Hero Crest & Gilded Progress Gauge */}
      <div className="relative z-10 flex w-full max-w-md flex-col items-center gap-5 text-center">
        {/* Ornate Antique-Gold Medallion Crest */}
        <div className="relative flex h-28 w-28 items-center justify-center">
          <div className="absolute inset-2 rounded-full bg-gradient-to-br from-amber-400/30 via-cyan-400/20 to-fuchsia-500/30 blur-xl animate-pulse" />
          <div className="relative flex h-[84%] w-[84%] items-center justify-center rounded-full border border-amber-200/40 bg-gradient-to-b from-[#17284a] to-[#081020] shadow-[inset_0_0_24px_rgba(251,191,36,0.3)]">
            <div className="flex items-center gap-1.5">
              <Flame className="h-4 w-4 text-orange-400 drop-shadow-[0_0_8px_rgba(251,146,60,0.9)]" />
              <Zap className="h-6 w-6 text-cyan-300 drop-shadow-[0_0_10px_rgba(56,189,248,0.95)]" />
              <MoonStar className="h-4 w-4 text-fuchsia-400 drop-shadow-[0_0_8px_rgba(217,70,239,0.9)]" />
            </div>
          </div>
          <img
            src="/icons/ui/skill_medallion_frame.svg"
            alt=""
            className="pointer-events-none absolute -inset-[10%] h-[120%] w-[120%] max-w-none object-contain drop-shadow-[0_8px_22px_rgba(0,0,0,0.85)]"
          />
        </div>

        {/* Gilded Game Title */}
        <div className="space-y-1.5">
          <h1 className="bg-gradient-to-b from-amber-50 via-amber-200 to-amber-500 bg-clip-text text-4xl font-black tracking-[0.22em] text-transparent drop-shadow-[0_4px_16px_rgba(245,158,11,0.35)] sm:text-5xl">
            AETHERMON
          </h1>
          <div className="flex items-center justify-center gap-3 text-[11px] font-extrabold tracking-[0.34em] uppercase text-cyan-200/85">
            <span className="h-[1px] w-8 bg-gradient-to-r from-transparent to-amber-300/70" />
            <span>Digital Synchro</span>
            <span className="h-[1px] w-8 bg-gradient-to-l from-transparent to-amber-300/70" />
          </div>
        </div>

        {/* Gilded Beveled RPG Loading Bar */}
        <div className="w-full max-w-sm space-y-2.5 pt-2">
          <div className="flex items-center justify-between px-1 text-[11px] font-bold tracking-wider">
            <span className="text-amber-100/95">{BOOT_STAGES[stageIdx]}</span>
            <span className="font-mono text-amber-300">{progress}%</span>
          </div>

          <div className="relative h-3.5 w-full overflow-hidden rounded-full border border-amber-300/55 bg-slate-950/90 p-[2px] shadow-[0_0_24px_rgba(245,158,11,0.25),inset_0_2px_6px_rgba(0,0,0,0.9)]">
            <div
              className="relative h-full rounded-full bg-gradient-to-r from-amber-500 via-yellow-300 to-cyan-300 transition-all duration-300 ease-out"
              style={{ width: `${progress}%` }}
            >
              <div className="absolute right-0 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-white shadow-[0_0_12px_#ffffff,0_0_20px_#38bdf8]" />
            </div>
          </div>

          <div className="flex items-center justify-center gap-4 pt-1 text-[9px] font-bold tracking-[0.2em] uppercase text-slate-400">
            <span className="text-orange-300/80">Fire</span>
            <span>◆</span>
            <span className="text-cyan-300/80">Thunder</span>
            <span>◆</span>
            <span className="text-fuchsia-300/80">Dark</span>
          </div>
        </div>
      </div>

      {/* Bottom RPG Gameplay Tip Banner */}
      <div className="relative z-10 flex max-w-xl items-center gap-2.5 rounded-xl border border-amber-300/25 bg-slate-950/70 px-4 py-2 text-[11px] text-slate-200 shadow-xl backdrop-blur-md">
        <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-black tracking-widest uppercase text-amber-300 border border-amber-300/40">
          TIP
        </span>
        <span className="font-medium tracking-wide">{GAME_TIPS[tipIdx]}</span>
      </div>
    </div>
  );
}
