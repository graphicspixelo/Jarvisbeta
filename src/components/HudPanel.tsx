import type { ReactNode } from 'react';
import type { ReactorTheme } from '../types';

interface HudPanelProps {
  title: string;
  icon: ReactNode;
  theme?: ReactorTheme;
  headerRight?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}

const ACCENT_BY_THEME: Record<
  ReactorTheme,
  {
    stroke: string;
    glow: string;
    dot: string;
    icon: string;
    divider: string;
  }
> = {
  crimson: {
    stroke: '#ff2332',
    glow: 'rgba(255, 28, 44, 0.42)',
    dot: 'bg-[#ff3b4a]',
    icon: 'text-[#ff3b4a]',
    divider: 'border-red-500/20',
  },
  overdrive: {
    stroke: '#ff5e24',
    glow: 'rgba(255, 92, 32, 0.45)',
    dot: 'bg-orange-400',
    icon: 'text-orange-400',
    divider: 'border-orange-500/25',
  },
  gold: {
    stroke: '#f5a623',
    glow: 'rgba(245, 166, 35, 0.36)',
    dot: 'bg-amber-400',
    icon: 'text-amber-400',
    divider: 'border-amber-500/22',
  },
  cobalt: {
    stroke: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.38)',
    dot: 'bg-sky-400',
    icon: 'text-sky-400',
    divider: 'border-sky-400/22',
  },
  stealth: {
    stroke: '#b91c28',
    glow: 'rgba(185, 28, 40, 0.28)',
    dot: 'bg-red-700',
    icon: 'text-red-500',
    divider: 'border-red-900/40',
  },
};

export function HudPanel({
  title,
  icon,
  theme = 'crimson',
  headerRight,
  footer,
  children,
  className = '',
}: HudPanelProps) {
  const accent = ACCENT_BY_THEME[theme];

  return (
    <section
      className={`relative flex flex-col min-h-0 bg-[#090205]/88 backdrop-blur-md ${className}`}
      style={{
        clipPath:
          'polygon(16px 0, calc(100% - 16px) 0, 100% 16px, 100% calc(100% - 16px), calc(100% - 16px) 100%, 16px 100%, 0 calc(100% - 16px), 0 16px)',
        boxShadow: `inset 0 0 28px rgba(255, 22, 38, 0.08)`,
      }}
    >
      {/* Crisp scalable chamfered glowing SVG border */}
      <svg
        aria-hidden="true"
        viewBox="0 0 320 260"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 w-full h-full z-10"
        style={{ filter: `drop-shadow(0 0 6px ${accent.glow})` }}
      >
        <polygon
          points="16,1 304,1 319,16 319,244 304,259 16,259 1,244 1,16"
          fill="none"
          stroke={accent.stroke}
          strokeOpacity="0.58"
          strokeWidth="1.25"
          vectorEffect="non-scaling-stroke"
        />
        {/* Hot corner highlight rails like the cockpit reference */}
        <polyline
          points="1,42 1,16 16,1 48,1"
          fill="none"
          stroke={accent.stroke}
          strokeWidth="2.4"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          points="272,1 304,1 319,16 319,42"
          fill="none"
          stroke={accent.stroke}
          strokeWidth="2.4"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          points="1,218 1,244 16,259 60,259"
          fill="none"
          stroke={accent.stroke}
          strokeWidth="2.4"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          points="260,259 304,259 319,244 319,218"
          fill="none"
          stroke={accent.stroke}
          strokeWidth="2.4"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      {/* Panel Header */}
      <div
        className={`relative z-20 flex items-center justify-between gap-2 px-4 py-2.5 border-b ${accent.divider} shrink-0`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className={`${accent.icon} shrink-0`}>{icon}</span>
          <h2 className="font-display text-[13.5px] font-semibold tracking-wide text-white truncate">
            {title}
          </h2>
        </div>
        {headerRight ? (
          <div className="shrink-0">{headerRight}</div>
        ) : (
          <div aria-hidden="true" className="flex items-center gap-1 opacity-75 shrink-0">
            <span className={`w-1 h-1 rounded-full ${accent.dot}`} />
            <span className={`w-1 h-1 rounded-full ${accent.dot}`} />
            <span className={`w-1 h-1 rounded-full ${accent.dot}`} />
          </div>
        )}
      </div>

      {/* Body */}
      <div className="relative z-20 flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>

      {/* Optional Bottom Link Bar */}
      {footer && (
        <div
          className={`relative z-20 px-4 py-2 border-t ${accent.divider} shrink-0 bg-[#0d0206]/65`}
        >
          {footer}
        </div>
      )}
    </section>
  );
}
