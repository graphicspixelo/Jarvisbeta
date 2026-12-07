import { Activity, Battery, BatteryCharging, Cpu, Wifi, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DeviceDiagnostics } from '../types';

interface SystemStatusGaugesProps {
  diagnostics: DeviceDiagnostics;
  audioLevel: number;
  isMicActive: boolean;
}

interface GaugeProps {
  percent: number; // 0..100
  stroke: string;
  glow: string;
  icon: ReactNode;
  value: string;
  label: string;
}

function CircularGauge({ percent, stroke, glow, icon, value, label }: GaugeProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  // Open 270-degree arc gauge matching the reference image
  const arcLen = circumference * 0.78;
  const filled = arcLen * (clamped / 100);

  return (
    <div className="flex flex-col items-center text-center min-w-0">
      <div className="relative w-12 h-12 flex items-center justify-center">
        <svg viewBox="0 0 54 54" className="w-full h-full rotate-[130deg]">
          <circle
            cx="27"
            cy="27"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeDasharray={`${arcLen} ${circumference}`}
          />
          <circle
            cx="27"
            cy="27"
            r={radius}
            fill="none"
            stroke={stroke}
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeDasharray={`${filled} ${circumference}`}
            style={{
              filter: `drop-shadow(0 0 5px ${glow})`,
              transition: 'stroke-dasharray 260ms ease-out',
            }}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-white/90">
          {icon}
        </span>
      </div>
      <span className="mt-1 text-[11px] font-semibold text-white tabular-nums leading-tight truncate max-w-full">
        {value}
      </span>
      <span className="text-[10px] text-[#9b8d91] leading-tight truncate max-w-full">{label}</span>
    </div>
  );
}

export function SystemStatusGauges({
  diagnostics,
  audioLevel,
  isMicActive,
}: SystemStatusGaugesProps) {
  const hasBat = typeof diagnostics.batteryPercent === 'number';
  const batPct = hasBat ? diagnostics.batteryPercent! : 100;
  const batValue = hasBat ? `${diagnostics.batteryPercent}%` : 'AC';
  const batLabel = diagnostics.batteryCharging ? 'Charging' : 'Battery';

  const netOnline = diagnostics.online;
  const netPct = netOnline ? 92 : 12;
  const netValue = netOnline
    ? diagnostics.connectionType
      ? diagnostics.connectionType.toUpperCase()
      : 'Online'
    : 'Offline';

  const cores = diagnostics.cpuCores;
  const cpuPct = cores ? Math.min(100, Math.max(20, (cores / 16) * 100)) : 0;
  const cpuValue = cores ? `${cores} Core` : 'N/A';

  const levelPct = Math.round(Math.min(100, Math.max(0, audioLevel * 135)));
  const audioValue = levelPct > 2 ? `${levelPct}%` : isMicActive ? 'Ready' : 'Idle';

  return (
    <div className="grid grid-cols-4 gap-1.5 px-2.5 py-3">
      <CircularGauge
        percent={batPct}
        stroke="#ff2b3a"
        glow="rgba(255,43,58,0.65)"
        icon={
          diagnostics.batteryCharging ? (
            <BatteryCharging className="w-3.5 h-3.5 text-red-300" />
          ) : (
            <Battery className="w-3.5 h-3.5" />
          )
        }
        value={batValue}
        label={batLabel}
      />
      <CircularGauge
        percent={netPct}
        stroke={netOnline ? '#22c55e' : '#ef4444'}
        glow={netOnline ? 'rgba(34,197,94,0.6)' : 'rgba(239,68,68,0.6)'}
        icon={
          netOnline ? (
            <Wifi className="w-3.5 h-3.5 text-emerald-300" />
          ) : (
            <WifiOff className="w-3.5 h-3.5 text-red-400" />
          )
        }
        value={netValue}
        label="Network"
      />
      <CircularGauge
        percent={cpuPct}
        stroke="#38bdf8"
        glow="rgba(56,189,248,0.6)"
        icon={<Cpu className="w-3.5 h-3.5 text-sky-300" />}
        value={cpuValue}
        label="Threads"
      />
      <CircularGauge
        percent={Math.max(isMicActive ? 16 : 6, levelPct)}
        stroke="#2dd4bf"
        glow="rgba(45,212,191,0.58)"
        icon={<Activity className="w-3.5 h-3.5 text-teal-300" />}
        value={audioValue}
        label="Audio"
      />
    </div>
  );
}
