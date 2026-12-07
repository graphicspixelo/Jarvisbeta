import { useEffect, useState } from 'react';
import {
  BellOff,
  Camera,
  Check,
  CloudSun,
  Flag,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  REACTOR_THEMES,
  formatStopwatchMs,
  formatTimerMs,
  type CalcHistoryItem,
  type DeviceDiagnostics,
  type JarvisAlarm,
  type JarvisNote,
  type JarvisSettings,
  type JarvisTask,
  type JarvisTimer,
  type WeatherSnapshot,
  type WorldClockCity,
} from '../types';

type SubTab = 'timers' | 'tasks' | 'world' | 'system';

interface ToolsPanelProps {
  timers: JarvisTimer[];
  alarms: JarvisAlarm[];
  stopwatchMs: number;
  stopwatchRunning: boolean;
  stopwatchLaps: number[];
  tasks: JarvisTask[];
  notes: JarvisNote[];
  weather: WeatherSnapshot | null;
  calcHistory: CalcHistoryItem[];
  diagnostics: DeviceDiagnostics;
  settings: JarvisSettings;
  onCreateTimer: (durationSeconds: number, label: string) => void;
  onToggleTimer: (id: string) => void;
  onResetTimer: (id: string) => void;
  onDeleteTimer: (id: string) => void;
  onDismissRinging: () => void;
  onCreateAlarm: (time24: string, label: string) => void;
  onToggleAlarm: (id: string) => void;
  onDeleteAlarm: (id: string) => void;
  onStopwatchAction: (action: 'start' | 'pause' | 'lap' | 'reset') => void;
  onAddTask: (text: string) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onClearDoneTasks: () => void;
  onAddNote: (title: string, content: string) => void;
  onDeleteNote: (id: string) => void;
  onFetchWeather: (city: string) => Promise<void>;
  onRunCalculation: (expr: string) => Promise<void>;
  onClearCalcHistory: () => void;
  onUpdateSetting: <K extends keyof JarvisSettings>(key: K, value: JarvisSettings[K]) => void;
  handTrackingEnabled: boolean;
  onToggleHandTracking: (enabled: boolean) => void;
  onOpenCamera: () => void;
  onRunProtocol: (protocol: 'briefing' | 'focus' | 'overdrive' | 'stealth') => void;
}

const TIMER_PRESETS = [
  { label: '1m', seconds: 60 },
  { label: '3m', seconds: 180 },
  { label: '5m', seconds: 300 },
  { label: '10m', seconds: 600 },
  { label: '25m', seconds: 1500 },
  { label: '45m', seconds: 2700 },
];

const EXTRA_CITIES: WorldClockCity[] = [
  { id: 'malibu', label: 'Malibu', timezone: 'America/Los_Angeles' },
  { id: 'ny', label: 'New York', timezone: 'America/New_York' },
  { id: 'london', label: 'London', timezone: 'Europe/London' },
  { id: 'paris', label: 'Paris', timezone: 'Europe/Paris' },
  { id: 'dubai', label: 'Dubai', timezone: 'Asia/Dubai' },
  { id: 'kolkata', label: 'Kolkata', timezone: 'Asia/Kolkata' },
  { id: 'singapore', label: 'Singapore', timezone: 'Asia/Singapore' },
  { id: 'tokyo', label: 'Tokyo', timezone: 'Asia/Tokyo' },
  { id: 'sydney', label: 'Sydney', timezone: 'Australia/Sydney' },
  { id: 'utc', label: 'UTC', timezone: 'UTC' },
];

function formatCityTime(tz: string, now: Date): { time: string; day: string } {
  try {
    const time = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(now);
    const day = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(now);
    return { time, day };
  } catch {
    return { time: '--:--', day: '' };
  }
}

export function ToolsPanel({
  timers,
  alarms,
  stopwatchMs,
  stopwatchRunning,
  stopwatchLaps,
  tasks,
  notes,
  weather,
  calcHistory,
  diagnostics,
  settings,
  onCreateTimer,
  onToggleTimer,
  onResetTimer,
  onDeleteTimer,
  onDismissRinging,
  onCreateAlarm,
  onToggleAlarm,
  onDeleteAlarm,
  onStopwatchAction,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onClearDoneTasks,
  onAddNote,
  onDeleteNote,
  onFetchWeather,
  onRunCalculation,
  onClearCalcHistory,
  onUpdateSetting,
  handTrackingEnabled,
  onToggleHandTracking,
  onOpenCamera,
  onRunProtocol,
}: ToolsPanelProps) {
  const [subTab, setSubTab] = useState<SubTab>('timers');
  const [customMin, setCustomMin] = useState('5');
  const [customSec, setCustomSec] = useState('0');
  const [customTimerLabel, setCustomTimerLabel] = useState('');
  const [alarmTime, setAlarmTime] = useState('08:00');
  const [alarmLabel, setAlarmLabel] = useState('');
  const [taskInput, setTaskInput] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [cityQuery, setCityQuery] = useState('');
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [calcExpr, setCalcExpr] = useState('');
  const [calcError, setCalcError] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState(() => new Date());

  useEffect(() => {
    if (subTab !== 'world') return;
    setClockNow(new Date());
    const id = window.setInterval(() => setClockNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [subTab]);

  const handleTimerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Math.max(0, Math.min(1440, Number(customMin) || 0));
    const secs = Math.max(0, Math.min(3599, Number(customSec) || 0));
    const total = Math.round(mins * 60 + secs);
    if (total <= 0) return;
    onCreateTimer(total, customTimerLabel.trim() || 'Timer');
    setCustomTimerLabel('');
  };

  const handleAlarmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{2}:\d{2}$/.test(alarmTime)) return;
    onCreateAlarm(alarmTime, alarmLabel.trim() || 'Alarm');
    setAlarmLabel('');
  };

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskInput.trim()) return;
    onAddTask(taskInput.trim());
    setTaskInput('');
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    onAddNote(noteTitle.trim() || 'Quick note', noteBody.trim());
    setNoteTitle('');
    setNoteBody('');
  };

  const handleWeatherSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cityQuery.trim() || weatherLoading) return;
    setWeatherError(null);
    setWeatherLoading(true);
    try {
      await onFetchWeather(cityQuery.trim());
      setCityQuery('');
    } catch (err) {
      setWeatherError(err instanceof Error ? err.message : 'Unable to fetch weather.');
    } finally {
      setWeatherLoading(false);
    }
  };

  const handleCalcSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calcExpr.trim()) return;
    setCalcError(null);
    try {
      await onRunCalculation(calcExpr.trim());
      setCalcExpr('');
    } catch (err) {
      setCalcError(err instanceof Error ? err.message : 'Invalid expression.');
    }
  };

  const activeTimerCount = timers.filter((t) => t.status === 'running' || t.status === 'ringing').length;
  const pendingTaskCount = tasks.filter((t) => !t.done).length;
  const hasRinging = timers.some((t) => t.status === 'ringing') || alarms.some((a) => a.ringing);
  const doneTaskCount = tasks.length - pendingTaskCount;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-5 pt-4 pb-3 border-b border-white/[0.07] space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#F4F2F2] tracking-wide">
              Tools & facilities
            </h2>
            <p className="text-xs text-[#8E878A] mt-0.5">Voice-controlled or manual</p>
          </div>

          {hasRinging ? (
            <button
              type="button"
              onClick={onDismissRinging}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <BellOff className="w-3.5 h-3.5" />
              Dismiss alert
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCamera}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#E8E2E4] bg-white/[0.06] hover:bg-white/[0.11] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Camera className="w-3.5 h-3.5" />
              Scan
            </button>
          )}
        </div>

        <div className="grid grid-cols-4 gap-1 p-1 bg-white/[0.04] rounded-lg border border-white/[0.07]">
          {(
            [
              { id: 'timers', label: activeTimerCount > 0 ? `Timers (${activeTimerCount})` : 'Timers' },
              { id: 'tasks', label: pendingTaskCount > 0 ? `Tasks (${pendingTaskCount})` : 'Tasks' },
              { id: 'world', label: 'World' },
              { id: 'system', label: 'System' },
            ] as Array<{ id: SubTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`py-1.5 px-1.5 text-[11.5px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap truncate ${
                subTab === tab.id
                  ? 'bg-red-600 text-white'
                  : 'text-[#A69FA2] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto jarvis-scroll px-5 py-5 space-y-6 divide-y divide-white/[0.07]">
        {subTab === 'timers' && (
          <>
            {/* Countdown Timers */}
            <section className="space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#D6D0D2]">Countdown timers</span>
                <span className="text-[11px] text-[#7F787B]">Say “Set a 5 minute timer”</span>
              </div>

              <div className="grid grid-cols-6 gap-1.5">
                {TIMER_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => onCreateTimer(p.seconds, `${p.label} timer`)}
                    className="py-1.5 text-xs font-mono tabular-nums text-[#DED8DA] bg-white/[0.05] hover:bg-red-600/25 hover:text-white border border-white/[0.08] rounded-md transition-colors cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleTimerSubmit} className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="flex items-center bg-[#121115] border border-white/[0.11] rounded-lg px-2.5 py-1.5 gap-1">
                    <input
                      type="number"
                      min={0}
                      max={1440}
                      value={customMin}
                      onChange={(e) => setCustomMin(e.target.value)}
                      aria-label="Minutes"
                      className="w-10 bg-transparent text-xs font-mono tabular-nums text-white text-center focus:outline-none"
                    />
                    <span className="text-xs text-[#7F787B]">m</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={customSec}
                      onChange={(e) => setCustomSec(e.target.value)}
                      aria-label="Seconds"
                      className="w-10 bg-transparent text-xs font-mono tabular-nums text-white text-center focus:outline-none"
                    />
                    <span className="text-xs text-[#7F787B]">s</span>
                  </div>
                  <input
                    type="text"
                    value={customTimerLabel}
                    onChange={(e) => setCustomTimerLabel(e.target.value)}
                    placeholder="Label (optional)"
                    maxLength={40}
                    className="flex-1 min-w-0 bg-[#121115] border border-white/[0.11] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-[#6B6568] focus:border-red-500"
                  />
                  <button
                    type="submit"
                    aria-label="Start timer"
                    className="px-3 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Start
                  </button>
                </div>
              </form>

              {timers.length === 0 ? (
                <p className="text-xs text-[#7F787B] py-1">No active timers.</p>
              ) : (
                <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  {timers.map((timer) => {
                    const ratio =
                      timer.totalMs > 0 ? Math.max(0, Math.min(1, timer.remainingMs / timer.totalMs)) : 0;
                    const ringing = timer.status === 'ringing';
                    return (
                      <li key={timer.id} className="py-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[#E5DFE1] truncate">
                              {timer.label}
                            </div>
                            <div
                              className={`text-xl font-mono font-medium tabular-nums tracking-tight mt-0.5 ${
                                ringing ? 'text-red-400' : 'text-white'
                              }`}
                            >
                              {ringing ? '00:00 · Complete' : formatTimerMs(timer.remainingMs)}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {ringing ? (
                              <button
                                type="button"
                                onClick={onDismissRinging}
                                className="px-2.5 py-1.5 text-xs font-semibold bg-red-600 hover:bg-red-500 text-white rounded-md cursor-pointer"
                              >
                                Stop
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onToggleTimer(timer.id)}
                                  aria-label={timer.status === 'running' ? 'Pause timer' : 'Resume timer'}
                                  className="p-1.5 rounded-md text-[#C6BFC2] hover:text-white hover:bg-white/[0.08] cursor-pointer"
                                >
                                  {timer.status === 'running' ? (
                                    <Pause className="w-3.5 h-3.5" />
                                  ) : (
                                    <Play className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onResetTimer(timer.id)}
                                  aria-label="Reset timer"
                                  className="p-1.5 rounded-md text-[#8E878A] hover:text-white hover:bg-white/[0.08] cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteTimer(timer.id)}
                              aria-label="Delete timer"
                              className="p-1.5 rounded-md text-[#8E878A] hover:text-red-400 hover:bg-white/[0.08] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="h-[2px] w-full bg-white/[0.07] overflow-hidden">
                          <div
                            className={`h-full transition-transform duration-200 origin-left ${
                              ringing ? 'bg-red-400' : 'bg-red-500'
                            }`}
                            style={{ transform: `scaleX(${ringing ? 1 : ratio})` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Precision Stopwatch */}
            <section className="pt-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#D6D0D2]">Stopwatch</span>
                <span className="text-[11px] text-[#7F787B]">
                  {stopwatchRunning ? 'Running' : stopwatchMs > 0 ? 'Paused' : 'Ready'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="text-2xl font-mono font-medium tabular-nums text-white tracking-tight">
                  {formatStopwatchMs(stopwatchMs)}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onStopwatchAction(stopwatchRunning ? 'pause' : 'start')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      stopwatchRunning
                        ? 'bg-red-600/20 text-red-200 border border-red-500/40'
                        : 'bg-white/[0.08] text-white hover:bg-white/[0.14]'
                    }`}
                  >
                    {stopwatchRunning ? 'Pause' : 'Start'}
                  </button>
                  <button
                    type="button"
                    disabled={!stopwatchRunning}
                    onClick={() => onStopwatchAction('lap')}
                    aria-label="Record lap"
                    className="p-1.5 text-[#C6BFC2] hover:text-white disabled:opacity-35 rounded-md hover:bg-white/[0.08] cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={stopwatchMs === 0 && !stopwatchRunning}
                    onClick={() => onStopwatchAction('reset')}
                    aria-label="Reset stopwatch"
                    className="p-1.5 text-[#8E878A] hover:text-white disabled:opacity-35 rounded-md hover:bg-white/[0.08] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {stopwatchLaps.length > 0 && (
                <ol className="max-h-28 overflow-y-auto jarvis-scroll divide-y divide-white/[0.05] text-xs font-mono tabular-nums border-t border-white/[0.06]">
                  {stopwatchLaps.map((lapMs, idx) => {
                    const lapNum = stopwatchLaps.length - idx;
                    const prev = stopwatchLaps[idx + 1] ?? 0;
                    const split = lapMs - prev;
                    return (
                      <li key={lapNum} className="py-1.5 flex items-center justify-between text-[#B5AEB1]">
                        <span>Lap {String(lapNum).padStart(2, '0')}</span>
                        <span className="text-[#7F787B]">+{formatStopwatchMs(split)}</span>
                        <span className="text-[#EAE4E6]">{formatStopwatchMs(lapMs)}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            {/* Alarms */}
            <section className="pt-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#D6D0D2]">Alarms</span>
                <span className="text-[11px] text-[#7F787B]">24-hour local clock</span>
              </div>

              <form onSubmit={handleAlarmSubmit} className="flex items-center gap-2">
                <input
                  type="time"
                  value={alarmTime}
                  onChange={(e) => setAlarmTime(e.target.value)}
                  aria-label="Alarm time"
                  className="bg-[#121115] border border-white/[0.11] rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-white"
                />
                <input
                  type="text"
                  value={alarmLabel}
                  onChange={(e) => setAlarmLabel(e.target.value)}
                  placeholder="Label"
                  maxLength={40}
                  className="flex-1 min-w-0 bg-[#121115] border border-white/[0.11] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-[#6B6568]"
                />
                <button
                  type="submit"
                  aria-label="Add alarm"
                  className="px-3 py-1.5 text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] text-white rounded-lg cursor-pointer shrink-0"
                >
                  Add
                </button>
              </form>

              {alarms.length === 0 ? (
                <p className="text-xs text-[#7F787B]">No alarms scheduled.</p>
              ) : (
                <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  {alarms.map((alarm) => (
                    <li key={alarm.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span
                          className={`font-mono text-sm tabular-nums ${
                            alarm.ringing
                              ? 'text-red-400 font-semibold'
                              : alarm.enabled
                              ? 'text-white'
                              : 'text-[#6B6568]'
                          }`}
                        >
                          {alarm.time24}
                        </span>
                        <span aria-hidden="true" className="mx-2 text-white/20">
                          ·
                        </span>
                        <span className="text-xs text-[#A69FA2] truncate">{alarm.label}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {alarm.ringing ? (
                          <button
                            type="button"
                            onClick={onDismissRinging}
                            className="px-2 py-1 text-[11px] font-semibold bg-red-600 text-white rounded cursor-pointer"
                          >
                            Dismiss
                          </button>
                        ) : (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={alarm.enabled}
                            aria-label={`Toggle alarm ${alarm.time24}`}
                            onClick={() => onToggleAlarm(alarm.id)}
                            className={`relative inline-flex h-4.5 w-8 rounded-full border transition-colors cursor-pointer ${
                              alarm.enabled
                                ? 'bg-red-600 border-red-500'
                                : 'bg-white/[0.08] border-white/[0.14]'
                            }`}
                          >
                            <span
                              className={`inline-block h-3 w-3 rounded-full bg-white transition-transform mt-[2px] ${
                                alarm.enabled ? 'translate-x-[15px]' : 'translate-x-[2px]'
                              }`}
                            />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteAlarm(alarm.id)}
                          aria-label="Delete alarm"
                          className="p-1 text-[#7F787B] hover:text-red-400 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}

        {subTab === 'tasks' && (
          <>
            {/* Reminders & Tasks */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#D6D0D2]">Reminders & tasks</span>
                {doneTaskCount > 0 && (
                  <button
                    type="button"
                    onClick={onClearDoneTasks}
                    className="text-[11px] text-[#8E878A] hover:text-white cursor-pointer"
                  >
                    Clear done ({doneTaskCount})
                  </button>
                )}
              </div>

              <form onSubmit={handleTaskSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={taskInput}
                  onChange={(e) => setTaskInput(e.target.value)}
                  placeholder="Add reminder or task…"
                  maxLength={180}
                  className="flex-1 min-w-0 bg-[#121115] border border-white/[0.11] rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-[#6B6568] focus:border-red-500"
                />
                <button
                  type="submit"
                  disabled={!taskInput.trim()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white rounded-lg cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </form>

              {tasks.length === 0 ? (
                <p className="text-xs text-[#7F787B]">
                  No tasks yet. Try saying “Hey Jarvis, remind me to review designs.”
                </p>
              ) : (
                <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  {tasks.map((task) => (
                    <li key={task.id} className="py-2.5 flex items-start justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => onToggleTask(task.id)}
                        className="flex items-start gap-2.5 text-left min-w-0 flex-1 cursor-pointer group"
                      >
                        <span
                          className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                            task.done
                              ? 'bg-red-600 border-red-500 text-white'
                              : 'border-white/[0.22] group-hover:border-red-400'
                          }`}
                        >
                          {task.done && <Check className="w-2.5 h-2.5" />}
                        </span>
                        <span
                          className={`text-xs leading-relaxed ${
                            task.done ? 'line-through text-[#6B6568]' : 'text-[#EAE4E6]'
                          }`}
                        >
                          {task.text}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTask(task.id)}
                        aria-label="Delete task"
                        className="p-1 text-[#7F787B] hover:text-red-400 cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Quick Notes */}
            <section className="pt-5 space-y-3">
              <span className="block text-xs font-medium text-[#D6D0D2]">Workshop notes</span>
              <form onSubmit={handleNoteSubmit} className="space-y-2">
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Title (optional)"
                  maxLength={80}
                  className="w-full bg-[#121115] border border-white/[0.11] rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-[#6B6568]"
                />
                <textarea
                  rows={2}
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Write a note, or say “Jarvis, take a note…”"
                  maxLength={600}
                  className="w-full bg-[#121115] border border-white/[0.11] rounded-lg px-3 py-2 text-xs text-white placeholder:text-[#6B6568] resize-none focus:border-red-500 focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={!noteBody.trim()}
                    className="px-3 py-1.5 text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 text-white rounded-lg cursor-pointer"
                  >
                    Save note
                  </button>
                </div>
              </form>

              {notes.length === 0 ? (
                <p className="text-xs text-[#7F787B]">No saved notes.</p>
              ) : (
                <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  {notes.map((note) => (
                    <li key={note.id} className="py-3 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 truncate">
                          <span className="font-medium text-[#EAE4E6]">{note.title}</span>
                          <span aria-hidden="true" className="mx-1.5 text-white/20">
                            ·
                          </span>
                          <span className="font-mono text-[11px] text-[#7F787B]">
                            {note.createdAt}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteNote(note.id)}
                          aria-label="Delete note"
                          className="p-1 text-[#7F787B] hover:text-red-400 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <p className="text-xs text-[#B5AEB1] leading-relaxed whitespace-pre-wrap">
                        {note.content}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}

        {subTab === 'world' && (
          <>
            {/* Live Weather */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#D6D0D2]">Live weather</span>
                <button
                  type="button"
                  onClick={() => onUpdateSetting('tempUnit', settings.tempUnit === 'C' ? 'F' : 'C')}
                  className="text-xs font-mono text-[#A69FA2] hover:text-white cursor-pointer"
                >
                  °{settings.tempUnit}
                </button>
              </div>

              <form onSubmit={handleWeatherSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={cityQuery}
                  onChange={(e) => setCityQuery(e.target.value)}
                  placeholder="City (e.g. Malibu, London, Tokyo)"
                  maxLength={80}
                  className="flex-1 min-w-0 bg-[#121115] border border-white/[0.11] rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-[#6B6568]"
                />
                <button
                  type="submit"
                  disabled={!cityQuery.trim() || weatherLoading}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 text-white rounded-lg cursor-pointer shrink-0"
                >
                  <Search className="w-3 h-3" />
                  {weatherLoading ? '…' : 'Check'}
                </button>
              </form>

              {weatherError && <p className="text-xs text-red-400">{weatherError}</p>}

              {weather ? (
                <div className="pt-1 space-y-2 border-t border-white/[0.06]">
                  <div className="flex items-baseline justify-between gap-2 pt-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">
                        {weather.location}
                      </div>
                      <div className="text-xs text-[#8E878A]">
                        {weather.condition}
                        {weather.country ? ` · ${weather.country}` : ''}
                      </div>
                    </div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-white shrink-0">
                      {settings.tempUnit === 'C'
                        ? `${weather.temperatureC}°C`
                        : `${weather.temperatureF}°F`}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums text-[#9E989A] pt-1">
                    <div>
                      <span className="text-[#6B6568] block font-sans">Feels like</span>
                      {settings.tempUnit === 'C'
                        ? `${weather.feelsLikeC}°C`
                        : `${weather.feelsLikeF}°F`}
                    </div>
                    <div>
                      <span className="text-[#6B6568] block font-sans">High / Low</span>
                      {settings.tempUnit === 'C'
                        ? `${weather.highC}° / ${weather.lowC}°`
                        : `${weather.highF}° / ${weather.lowF}°`}
                    </div>
                    <div>
                      <span className="text-[#6B6568] block font-sans">Humidity · Wind</span>
                      {weather.humidity}% ·{' '}
                      {settings.tempUnit === 'C' ? `${weather.windKph}kph` : `${weather.windMph}mph`}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs text-[#7F787B]">
                  <CloudSun className="w-4 h-4 shrink-0" />
                  <span>Ask “What’s the weather in Tokyo?” or search above.</span>
                </div>
              )}
            </section>

            {/* World Clock */}
            <section className="pt-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#D6D0D2]">World clock</span>
                <select
                  aria-label="Add world clock city"
                  value=""
                  onChange={(e) => {
                    const found = EXTRA_CITIES.find((c) => c.id === e.target.value);
                    if (found && !settings.worldClocks.some((w) => w.id === found.id)) {
                      onUpdateSetting('worldClocks', [...settings.worldClocks, found]);
                    }
                  }}
                  className="bg-transparent text-xs text-[#9E989A] hover:text-white cursor-pointer focus:outline-none"
                >
                  <option value="" className="bg-[#121115]">
                    + Add city
                  </option>
                  {EXTRA_CITIES.filter(
                    (c) => !settings.worldClocks.some((w) => w.id === c.id)
                  ).map((c) => (
                    <option key={c.id} value={c.id} className="bg-[#121115]">
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                {settings.worldClocks.map((city) => {
                  const formatted = formatCityTime(city.timezone, clockNow);
                  return (
                    <li key={city.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#EAE4E6]">{city.label}</div>
                        <div className="text-[11px] text-[#7F787B]">{formatted.day}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-xs tabular-nums text-white">
                          {formatted.time}
                        </span>
                        {settings.worldClocks.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSetting(
                                'worldClocks',
                                settings.worldClocks.filter((c) => c.id !== city.id)
                              )
                            }
                            aria-label={`Remove ${city.label}`}
                            className="text-[#6B6568] hover:text-red-400 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Scientific Calculator & Unit Log */}
            <section className="pt-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#D6D0D2]">Calculator</span>
                {calcHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearCalcHistory}
                    className="text-[11px] text-[#8E878A] hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <form onSubmit={handleCalcSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={calcExpr}
                  onChange={(e) => setCalcExpr(e.target.value)}
                  placeholder="e.g. sqrt(144) + 2^10"
                  maxLength={180}
                  className="flex-1 min-w-0 bg-[#121115] border border-white/[0.11] rounded-lg px-3 py-1.5 text-xs font-mono text-white placeholder:text-[#6B6568]"
                />
                <button
                  type="submit"
                  disabled={!calcExpr.trim()}
                  className="px-3 py-1.5 text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 text-white rounded-lg cursor-pointer shrink-0"
                >
                  =
                </button>
              </form>
              {calcError && <p className="text-xs text-red-400">{calcError}</p>}

              {calcHistory.length > 0 ? (
                <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06] font-mono tabular-nums text-xs">
                  {calcHistory.slice(0, 8).map((item) => (
                    <li key={item.id} className="py-2 flex items-center justify-between gap-2">
                      <span className="text-[#9E989A] truncate">{item.expression}</span>
                      <span className="text-white font-medium shrink-0">{item.result}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#7F787B]">
                  Supports trig, powers, factorials, and voice unit conversions.
                </p>
              )}
            </section>
          </>
        )}

        {subTab === 'system' && (
          <>
            {/* Quick Protocols */}
            <section className="space-y-3">
              <span className="block text-xs font-medium text-[#D6D0D2]">Quick protocols</span>
              <div className="divide-y divide-white/[0.06] border-y border-white/[0.07]">
                {[
                  {
                    id: 'briefing' as const,
                    title: 'Morning briefing',
                    desc: 'Date, pending tasks, alarms, and weather summary',
                  },
                  {
                    id: 'focus' as const,
                    title: '25-minute focus session',
                    desc: 'Starts Pomodoro timer and enables ambient hum',
                  },
                  {
                    id: 'overdrive' as const,
                    title: 'House Party mode',
                    desc: 'Switches reactor core to overdrive surge',
                  },
                  {
                    id: 'stealth' as const,
                    title: 'Night standby',
                    desc: 'Low-glare deep ruby core and quiet ambient state',
                  },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onRunProtocol(item.id)}
                    className="w-full py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer group"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#EAE4E6] group-hover:text-white">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-[#7F787B] truncate">{item.desc}</div>
                    </div>
                    <span className="text-xs text-red-400/80 group-hover:text-red-300 shrink-0">
                      Run
                    </span>
                  </button>
                ))}
              </div>
            </section>

            {/* Arc Reactor Theme & Environment */}
            <section className="pt-5 space-y-3.5">
              <span className="block text-xs font-medium text-[#D6D0D2]">Arc Reactor core</span>
              <div className="grid grid-cols-5 gap-1.5">
                {REACTOR_THEMES.map((t) => {
                  const active = settings.reactorTheme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onUpdateSetting('reactorTheme', t.id)}
                      title={t.note}
                      className={`py-2 px-1 rounded-lg border text-[11px] font-medium flex flex-col items-center gap-1.5 transition-colors cursor-pointer ${
                        active
                          ? 'border-white/45 bg-white/[0.09] text-white'
                          : 'border-white/[0.08] bg-white/[0.02] text-[#9E989A] hover:text-white'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: t.swatch }}
                      />
                      <span className="truncate max-w-full">{t.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-3 pt-1">
                <SwitchItem
                  label="Hand gesture tracking"
                  desc="Move, tilt, pinch-drag, zoom, and spin the reactor with your webcam."
                  checked={handTrackingEnabled}
                  onChange={onToggleHandTracking}
                />
                {handTrackingEnabled && (
                  <div className="pt-1 pl-0.5 text-[11px] text-[#8E878A] space-y-1 border-t border-white/[0.06]">
                    <div>Open palm — glide & tilt hologram in 3D</div>
                    <div>Pinch thumb + index — grab, pull & spin rings</div>
                    <div>Fist / Two hands — condense or scale size</div>
                    <div>Quick swipe — whip-spin rings & fire shockwave</div>
                    <div>Hold two fingers — wake J.A.R.V.I.S. hands-free</div>
                  </div>
                )}
                <SwitchItem
                  label="Ambient reactor hum"
                  desc="Subtle low-frequency focus drone via Web Audio."
                  checked={settings.ambientHum}
                  onChange={(val) => onUpdateSetting('ambientHum', val)}
                />
                <SwitchItem
                  label="Live web search"
                  desc="Ground answers with Google Search for news and facts."
                  checked={settings.webSearchEnabled}
                  onChange={(val) => onUpdateSetting('webSearchEnabled', val)}
                />
              </div>
            </section>

            {/* Real Browser Device Diagnostics */}
            <section className="pt-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#D6D0D2]">Device status</span>
                <span className="text-[11px] text-[#7F787B]">Browser reported</span>
              </div>
              <dl className="divide-y divide-white/[0.06] border-t border-white/[0.06] text-xs">
                <DiagRow
                  label="Network"
                  value={
                    diagnostics.online
                      ? `Online${diagnostics.connectionType ? ` · ${diagnostics.connectionType.toUpperCase()}` : ''}`
                      : 'Offline'
                  }
                />
                <DiagRow
                  label="Battery"
                  value={
                    diagnostics.batteryPercent !== null
                      ? `${diagnostics.batteryPercent}%${diagnostics.batteryCharging ? ' · Charging' : ''}`
                      : 'Unavailable'
                  }
                />
                <DiagRow
                  label="CPU threads"
                  value={diagnostics.cpuCores !== null ? String(diagnostics.cpuCores) : 'Unavailable'}
                />
                <DiagRow
                  label="Device memory"
                  value={diagnostics.memoryGb !== null ? `${diagnostics.memoryGb} GB` : 'Unavailable'}
                />
                <DiagRow label="Display" value={diagnostics.screen} />
                <DiagRow label="Timezone" value={diagnostics.timezone} />
              </dl>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function DiagRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="py-2 flex items-center justify-between gap-3">
      <dt className="text-[#8E878A]">{label}</dt>
      <dd className="font-mono tabular-nums text-[#E5DFE1] truncate text-right">{value}</dd>
    </div>
  );
}

function SwitchItem({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-start justify-between gap-3 text-left cursor-pointer group"
    >
      <div className="min-w-0">
        <div className="text-xs font-medium text-[#E5DFE1] group-hover:text-white">{label}</div>
        <div className="text-[11px] text-[#7F787B] leading-snug mt-0.5">{desc}</div>
      </div>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border transition-colors mt-0.5 ${
          checked ? 'bg-red-600 border-red-500' : 'bg-white/[0.08] border-white/[0.14]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform duration-150 mt-[2px] ${
            checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
    </button>
  );
}
