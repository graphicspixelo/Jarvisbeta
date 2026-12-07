import type { AssistantState, ReactorTheme } from '../types';

interface HoloPedestalProps {
  theme: ReactorTheme;
  state: AssistantState;
  audioLevel: number;
}

const COLORS: Record<ReactorTheme, { main: string; hot: string; soft: string }> = {
  crimson: { main: '#ff1f2d', hot: '#ffd4d0', soft: 'rgba(255, 28, 44, 0.5)' },
  overdrive: { main: '#ff5e1f', hot: '#ffe8c8', soft: 'rgba(255, 96, 32, 0.55)' },
  gold: { main: '#f5a623', hot: '#fff1cc', soft: 'rgba(245, 166, 35, 0.45)' },
  cobalt: { main: '#38bdf8', hot: '#e0f6ff', soft: 'rgba(56, 189, 248, 0.48)' },
  stealth: { main: '#a81826', hot: '#f5b8bd', soft: 'rgba(168, 24, 38, 0.35)' },
};

export function HoloPedestal({ theme, state, audioLevel }: HoloPedestalProps) {
  const c = COLORS[theme];
  const activeBoost =
    state === 'speaking'
      ? 0.95 + audioLevel * 0.4
      : state === 'awake' || state === 'thinking'
      ? 0.95
      : state === 'listening'
      ? 0.78
      : 0.62;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative w-[min(92%,520px)] h-[92px] sm:h-[108px] -mt-10 sm:-mt-12 flex items-end justify-center select-none"
    >
      <svg
        viewBox="0 0 560 150"
        className="w-full h-full overflow-visible"
        style={{ opacity: Math.min(1, activeBoost) }}
      >
        <defs>
          <radialGradient id="holoFloorGlow" cx="50%" cy="68%" r="50%">
            <stop offset="0%" stopColor={c.hot} stopOpacity="0.95" />
            <stop offset="16%" stopColor={c.main} stopOpacity="0.7" />
            <stop offset="52%" stopColor={c.main} stopOpacity="0.22" />
            <stop offset="100%" stopColor={c.main} stopOpacity="0" />
          </radialGradient>
          <linearGradient id="holoBeamGrad" x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor={c.hot} stopOpacity="0.7" />
            <stop offset="22%" stopColor={c.main} stopOpacity="0.42" />
            <stop offset="100%" stopColor={c.main} stopOpacity="0" />
          </linearGradient>
          <filter id="holoBlur" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
        </defs>

        {/* Upward volumetric projection cone rays */}
        <polygon points="210,104 350,104 422,-32 138,-32" fill="url(#holoBeamGrad)" opacity="0.48" />
        <polygon points="242,104 318,104 352,-26 208,-26" fill="url(#holoBeamGrad)" opacity="0.65" />
        <line x1="280" y1="104" x2="280" y2="-28" stroke={c.hot} strokeWidth="1.6" strokeOpacity="0.48" />
        <line x1="262" y1="104" x2="226" y2="-22" stroke={c.main} strokeWidth="1" strokeOpacity="0.4" />
        <line x1="298" y1="104" x2="334" y2="-22" stroke={c.main} strokeWidth="1" strokeOpacity="0.4" />
        <line x1="244" y1="104" x2="178" y2="-16" stroke={c.main} strokeWidth="0.9" strokeOpacity="0.3" />
        <line x1="316" y1="104" x2="382" y2="-16" stroke={c.main} strokeWidth="0.9" strokeOpacity="0.3" />

        {/* Ambient floor bloom */}
        <ellipse cx="280" cy="106" rx="250" ry="38" fill="url(#holoFloorGlow)" />

        {/* Horizontal scan flare line */}
        <line
          x1="40"
          y1="106"
          x2="520"
          y2="106"
          stroke={c.main}
          strokeWidth="1"
          strokeOpacity="0.32"
        />

        {/* Perspective concentric holographic rings */}
        <ellipse
          cx="280"
          cy="106"
          rx="236"
          ry="34"
          fill="none"
          stroke={c.main}
          strokeWidth="1.2"
          strokeOpacity="0.35"
          strokeDasharray="18 8 4 8"
        />
        <ellipse
          cx="280"
          cy="106"
          rx="192"
          ry="27"
          fill="none"
          stroke={c.main}
          strokeWidth="1.8"
          strokeOpacity="0.6"
        />
        <ellipse
          cx="280"
          cy="106"
          rx="156"
          ry="21"
          fill="none"
          stroke={c.main}
          strokeWidth="1"
          strokeOpacity="0.52"
          strokeDasharray="28 12"
        />
        <ellipse
          cx="280"
          cy="105"
          rx="118"
          ry="16"
          fill="none"
          stroke={c.main}
          strokeWidth="2.4"
          strokeOpacity="0.82"
          filter="url(#holoBlur)"
        />
        <ellipse
          cx="280"
          cy="105"
          rx="118"
          ry="16"
          fill="none"
          stroke={c.hot}
          strokeWidth="1.2"
          strokeOpacity="0.88"
        />
        <ellipse
          cx="280"
          cy="105"
          rx="74"
          ry="10"
          fill="none"
          stroke={c.main}
          strokeWidth="1.6"
          strokeOpacity="0.9"
        />

        {/* Bright arc side segments matching reference base */}
        <path
          d="M 110 118 A 192 27 0 0 0 184 129"
          fill="none"
          stroke={c.hot}
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.85"
        />
        <path
          d="M 376 129 A 192 27 0 0 0 450 118"
          fill="none"
          stroke={c.hot}
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.85"
        />

        {/* Glowing central emitter core */}
        <ellipse cx="280" cy="105" rx="44" ry="7" fill={c.main} opacity="0.6" filter="url(#holoBlur)" />
        <ellipse cx="280" cy="105" rx="26" ry="4" fill={c.hot} className="holo-pulse" />
      </svg>
    </div>
  );
}
