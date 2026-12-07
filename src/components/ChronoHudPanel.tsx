import { useState } from 'react';
import {
  AlarmClock,
  BellOff,
  Flag,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer as TimerIcon,
  Trash2,
} from 'lucide-react';
import {
  formatStopwatchMs,
  formatTimerMs,
  type JarvisAlarm,
  type JarvisTimer,
  type ReactorTheme,
} from '../types';
import { HudPanel } from './HudPanel';

type ChronoTab = 'timers' | 'stopwatch' | 'alarms';

interface ChronoHudPanelProps {
  theme: ReactorTheme;
  timers: JarvisTimer[];
  alarms: JarvisAlarm[];
  stopwatchMs: number;
  stopwatchRunning: boolean;
  stopwatchLaps: number[];
  onCreateTimer: (durationSeconds: number, label: string) => void;
  onToggleTimer: (id: string) => void;
  onResetTimer: (id: string) => void;
  onDeleteTimer: (id: string) => void;
  onDismissRinging: () => void;
  onCreateAlarm: (time24: string, label: string) => void;
  onToggleAlarm: (id: string) => void;
  onDeleteAlarm: (id: string) => void;
  onStopwatchAction: (action: 'start' | 'pause' | 'lap' | 'reset') => void;
  className?: string;
}

const PRESETS = [
  { label: '1m', secs: 60, name: '1m Quick' },
  { label: '5m', secs: 300, name: '5m Timer' },
  { label: '10m', secs: 600, name: '10m Timer' },
  { label: '25m', secs: 1500, name: 'Focus' },
];

export function ChronoHudPanel({
  theme,
  timers,
  alarms,
  stopwatchMs,
  stopwatchRunning,
  stopwatchLaps,
  onCreateTimer,
  onToggleTimer,
  onResetTimer,
  onDeleteTimer,
  onDismissRinging,
  onCreateAlarm,
  onToggleAlarm,
  onDeleteAlarm,
  onStopwatchAction,
  className = '',
}: ChronoHudPanelProps) {
  const [tab, setTab] = useState<ChronoTab>('timers');
  const [showAdd, setShowAdd] = useState(false);
  const [mins, setMins] = useState('5');
  const [secs, setSecs] = useState('0');
  const [timerLabel, setTimerLabel] = useState('');
  const [alarmTime, setAlarmTime] = useState('07:30');
  const [alarmLabel, setAlarmLabel] = useState('');

  const handleAddTimer = (e: React.FormEvent) => {
    e.preventDefault();
    const total = Math.max(1, (Number(mins) || 0) * 60 + (Number(secs) || 0));
    onCreateTimer(total, timerLabel.trim() || `${Math.max(1, Math.round(total / 60))}m Timer`);
    setTimerLabel('');
    setShowAdd(false);
  };

  const handleAddAlarm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{2}:\d{2}$/.test(alarmTime)) return;
    onCreateAlarm(alarmTime, alarmLabel.trim() || 'Alarm');
    setAlarmLabel('');
    setShowAdd(false);
  };

  const hasRinging = timers.some((t) => t.status === 'ringing') || alarms.some((a) => a.ringing);

  const footer = hasRinging ? (
    <button
      type="button"
      onClick={onDismissRinging}
      className="w-full flex items-center justify-center gap-1.5 py-1 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded transition-colors cursor-pointer"
    >
      <BellOff className="w-3.5 h-3.5" />
      Dismiss Alert
    </button>
  ) : tab === 'stopwatch' ? (
    <div className="flex items-center justify-center gap-4 text-xs">
      <button
        type="button"
        onClick={() => onStopwatchAction(stopwatchRunning ? 'pause' : 'start')}
        className="inline-flex items-center gap-1.5 font-medium text-white hover:text-red-300 cursor-pointer whitespace-nowrap"
      >
        {stopwatchRunning ? <Pause className="w-3.5 h-3.5 text-red-400" /> : <Play className="w-3.5 h-3.5 text-red-400" />}
        {stopwatchRunning ? 'Pause' : stopwatchMs > 0 ? 'Resume' : 'Start Stopwatch'}
      </button>
      {stopwatchMs > 0 && (
        <>
          <span className="text-red-500/35">•</span>
          <button
            type="button"
            onClick={() => onStopwatchAction(stopwatchRunning ? 'lap' : 'reset')}
            className="inline-flex items-center gap-1 text-[#b5a7ab] hover:text-white cursor-pointer whitespace-nowrap"
          >
            {stopwatchRunning ? <Flag className="w-3 h-3" /> : <RotateCcw className="w-3 h-3" />}
            {stopwatchRunning ? 'Lap' : 'Reset'}
          </button>
        </>
      )}
    </div>
  ) : (
    <button
      type="button"
      onClick={() => setShowAdd((v) => !v)}
      className="w-full flex items-center justify-center gap-1.5 py-0.5 text-xs font-medium text-[#f4ecee] hover:text-red-300 transition-colors cursor-pointer whitespace-nowrap"
    >
      <Plus className="w-3.5 h-3.5 text-red-400" />
      {showAdd ? 'Close Form' : tab === 'timers' ? 'Set Custom Timer' : 'Set New Alarm'}
    </button>
  );

  return (
    <HudPanel
      title="Chrono & Timers"
      icon={<TimerIcon className="w-4 h-4" />}
      theme={theme}
      footer={footer}
      className={className}
    >
      {/* Glowing 3-tab bar mirroring screenshot */}
      <div className="grid grid-cols-3 gap-1 px-3 pt-2.5 pb-2 shrink-0">
        {(
          [
            { id: 'timers', label: 'Timers' },
            { id: 'stopwatch', label: 'Watch' },
            { id: 'alarms', label: 'Alarms' },
          ] as Array<{ id: ChronoTab; label: string }>
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setShowAdd(false);
              }}
              className={`py-1.5 px-2 text-[11.5px] font-medium rounded transition-all cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-gradient-to-b from-red-600/80 to-red-900/75 text-white border border-red-400/80 shadow-[0_0_12px_rgba(255,30,46,0.45)]'
                  : 'text-[#a89ca0] hover:text-white border border-transparent hover:bg-red-500/10'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto jarvis-scroll px-3 pb-2 space-y-2">
        {tab === 'timers' && (
          <>
            {showAdd && (
              <form
                onSubmit={handleAddTimer}
                className="p-2.5 rounded bg-red-950/25 border border-red-500/35 space-y-2"
              >
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="text-[10px] text-[#a89ca0] block">
                    Min
                    <input
                      type="number"
                      min={0}
                      max={1440}
                      value={mins}
                      onChange={(e) => setMins(e.target.value)}
                      className="mt-0.5 w-full bg-black/70 border border-red-500/30 rounded px-2 py-1 text-xs font-mono text-white tabular-nums"
                    />
                  </label>
                  <label className="text-[10px] text-[#a89ca0] block">
                    Sec
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={secs}
                      onChange={(e) => setSecs(e.target.value)}
                      className="mt-0.5 w-full bg-black/70 border border-red-500/30 rounded px-2 py-1 text-xs font-mono text-white tabular-nums"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={timerLabel}
                  onChange={(e) => setTimerLabel(e.target.value)}
                  placeholder="Label (e.g. Tea, Workout)"
                  maxLength={40}
                  className="w-full bg-black/70 border border-red-500/30 rounded px-2 py-1 text-xs text-white placeholder:text-[#6f6367]"
                />
                <button
                  type="submit"
                  className="w-full py-1.5 text-[11px] font-semibold bg-red-600 hover:bg-red-500 text-white rounded cursor-pointer"
                >
                  Start Timer
                </button>
              </form>
            )}

            {/* Quick launch presets */}
            <div className="grid grid-cols-4 gap-1 pt-0.5">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => onCreateTimer(p.secs, p.name)}
                  className="py-1 text-[11px] font-mono tabular-nums text-[#e6dadd] bg-red-950/30 hover:bg-red-600/40 border border-red-500/25 hover:border-red-400/60 rounded transition-colors cursor-pointer"
                >
                  +{p.label}
                </button>
              ))}
            </div>

            {timers.length === 0 ? (
              <div className="py-5 text-center space-y-1">
                <p className="text-xs text-[#9b8d91]">No active timers</p>
                <p className="text-[11px] text-[#6d6064]">
                  Tap a preset or say “Hey Jarvis, 5 minute timer”
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-red-500/15">
                {timers.map((t) => {
                  const pct =
                    t.totalMs > 0
                      ? Math.max(0, Math.min(100, (t.remainingMs / t.totalMs) * 100))
                      : 0;
                  return (
                    <li key={t.id} className="py-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border ${
                              t.status === 'ringing'
                                ? 'bg-red-600/35 border-red-400 text-white animate-pulse'
                                : t.status === 'running'
                                ? 'bg-red-950/60 border-red-500/50 text-red-300'
                                : 'bg-white/[0.04] border-white/15 text-[#9b8d91]'
                            }`}
                          >
                            <TimerIcon className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-white truncate">{t.label}</p>
                            <p className="text-[11px] font-mono tabular-nums text-red-300">
                              {t.status === 'ringing' ? 'COMPLETE' : formatTimerMs(t.remainingMs)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          {t.status !== 'ringing' && (
                            <>
                              <button
                                type="button"
                                onClick={() => onToggleTimer(t.id)}
                                aria-label={t.status === 'running' ? 'Pause timer' : 'Resume timer'}
                                className="p-1 text-[#c9bcc0] hover:text-white cursor-pointer"
                              >
                                {t.status === 'running' ? (
                                  <Pause className="w-3.5 h-3.5" />
                                ) : (
                                  <Play className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => onResetTimer(t.id)}
                                aria-label="Reset timer"
                                className="p-1 text-[#8f8185] hover:text-white cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteTimer(t.id)}
                            aria-label="Delete timer"
                            className="p-1 text-[#8f8185] hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="h-[2px] w-full bg-white/[0.08] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-red-700 via-red-500 to-rose-300 transition-[width] duration-200"
                          style={{ width: `${t.status === 'ringing' ? 100 : pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}

        {tab === 'stopwatch' && (
          <div className="py-3 space-y-3">
            <div className="text-center py-2 border-y border-red-500/20 bg-red-950/15 rounded">
              <div className="font-mono text-2xl font-semibold text-white tabular-nums tracking-wider">
                {formatStopwatchMs(stopwatchMs)}
              </div>
              <div className="text-[10.5px] text-red-300/80 mt-0.5">
                {stopwatchRunning ? 'Running' : stopwatchMs > 0 ? 'Paused' : 'Ready'}
              </div>
            </div>
            {stopwatchLaps.length > 0 && (
              <ul className="divide-y divide-red-500/12 text-xs font-mono tabular-nums">
                {stopwatchLaps.slice(0, 8).map((lap, idx) => (
                  <li key={`${lap}-${idx}`} className="py-1 flex items-center justify-between text-[#d4c8cc]">
                    <span className="text-[#8f8185]">Lap {stopwatchLaps.length - idx}</span>
                    <span>{formatStopwatchMs(lap)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'alarms' && (
          <>
            {showAdd && (
              <form
                onSubmit={handleAddAlarm}
                className="p-2.5 rounded bg-red-950/25 border border-red-500/35 space-y-2"
              >
                <input
                  type="time"
                  value={alarmTime}
                  onChange={(e) => setAlarmTime(e.target.value)}
                  className="w-full bg-black/70 border border-red-500/30 rounded px-2 py-1 text-xs font-mono text-white"
                />
                <input
                  type="text"
                  value={alarmLabel}
                  onChange={(e) => setAlarmLabel(e.target.value)}
                  placeholder="Label (e.g. Briefing)"
                  maxLength={40}
                  className="w-full bg-black/70 border border-red-500/30 rounded px-2 py-1 text-xs text-white placeholder:text-[#6f6367]"
                />
                <button
                  type="submit"
                  className="w-full py-1.5 text-[11px] font-semibold bg-red-600 hover:bg-red-500 text-white rounded cursor-pointer"
                >
                  Save Alarm
                </button>
              </form>
            )}

            {alarms.length === 0 ? (
              <div className="py-6 text-center space-y-1">
                <p className="text-xs text-[#9b8d91]">No scheduled alarms</p>
                <p className="text-[11px] text-[#6d6064]">Say “Set an alarm for 7:30 AM”</p>
              </div>
            ) : (
              <ul className="divide-y divide-red-500/15">
                {alarms.map((a) => (
                  <li key={a.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <AlarmClock
                        className={`w-3.5 h-3.5 shrink-0 ${
                          a.ringing
                            ? 'text-red-300 animate-pulse'
                            : a.enabled
                            ? 'text-red-400'
                            : 'text-[#6c6064]'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-white tabular-nums">
                          {a.time24}
                        </p>
                        <p className="text-[11px] text-[#a89ca0] truncate">{a.label}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={a.enabled}
                        onClick={() => onToggleAlarm(a.id)}
                        className={`w-7 h-4 rounded-full border transition-colors cursor-pointer relative ${
                          a.enabled
                            ? 'bg-red-600 border-red-400'
                            : 'bg-white/[0.07] border-white/15'
                        }`}
                      >
                        <span
                          className={`block w-2.5 h-2.5 rounded-full bg-white transition-transform mt-[2px] ${
                            a.enabled ? 'translate-x-[14px]' : 'translate-x-[2px]'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAlarm(a.id)}
                        aria-label="Delete alarm"
                        className="p-1 text-[#8f8185] hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </HudPanel>
  );
}
