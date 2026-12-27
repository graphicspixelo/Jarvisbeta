import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUp,
  AudioLines,
  Battery,
  BatteryCharging,
  BellOff,
  BrainCircuit,
  Camera,
  Hand,
  Loader2,
  Mic,
  Square,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { ArcReactor } from './components/ArcReactor';
import { ChronoHudPanel } from './components/ChronoHudPanel';
import { FeedHudPanel } from './components/FeedHudPanel';
import { HandTrackerHud } from './components/HandTrackerHud';
import { HoloPedestal } from './components/HoloPedestal';
import { HudPanel } from './components/HudPanel';
import { SystemStatusGauges } from './components/SystemStatusGauges';
import { TasksHudPanel } from './components/TasksHudPanel';
import { VisionScannerModal } from './components/VisionScannerModal';
import {
  DEFAULT_SETTINGS,
  DEFAULT_WORLD_CLOCKS,
  createInitialHandPose,
  formatStopwatchMs,
  formatTimerMs,
  type AssistantState,
  type CalcHistoryItem,
  type ConclusionAnalysis,
  type DeviceDiagnostics,
  type GroundingSource,
  type HandPoseState,
  type JarvisActionRecord,
  type JarvisAlarm,
  type JarvisNote,
  type JarvisSettings,
  type JarvisTask,
  type JarvisTimer,
  type PanelTab,
  type ReactorTheme,
  type TranscriptMessage,
  type WeatherSnapshot,
} from './types';
import { audioEngine, rankBrowserVoices } from './utils/audioEngine';
import { downloadStandaloneHtml } from './utils/exportSingleHtml';
import { detectWakeWord } from './utils/wakeWord';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
  readonly message?: string;
}

interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onstart: ((ev: Event) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: ((ev: Event) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const STORAGE_KEYS = {
  settings: 'jarvis_settings_v3',
  timers: 'jarvis_timers_v1',
  alarms: 'jarvis_alarms_v1',
  tasks: 'jarvis_tasks_v1',
  notes: 'jarvis_notes_v1',
  calc: 'jarvis_calc_v1',
  weather: 'jarvis_weather_v1',
} as const;

const AWAKE_TIMEOUT_MS = 11000;
const FOLLOWUP_TIMEOUT_MS = 8500;
const INTERIM_SILENCE_SUBMIT_MS = 1550;
const CHAT_TIMEOUT_MS = 90000;

function readStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const NEURAL_MIGRATION_KEY = 'jarvis_neural_orb_default_v1';

function isMultiConclusionQuery(text: string): boolean {
  const q = text.toLowerCase();
  return /\b(all possible conclusions?|all possibilities|every possible outcome|possible conclusions?|possible outcomes?|simulate (all )?(scenarios?|outcomes?)|analy[sz]e (all )?(scenarios?|outcomes?|possibilities|conclusions?)|pros and cons|weigh (all )?(options|outcomes)|what are the (chances|outcomes|possibilities|scenarios)|conclusion matrix)\b/.test(
    q
  );
}

async function safeReadJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Server returned an unexpected response (${response.status}). Please retry.`);
  }
}

function loadSavedSettings(): JarvisSettings {
  const parsed = readStorage<Partial<JarvisSettings>>(STORAGE_KEYS.settings, {});
  let migratedStyle = parsed.reactorStyle;
  if (typeof window !== 'undefined') {
    try {
      if (!window.localStorage.getItem(NEURAL_MIGRATION_KEY)) {
        window.localStorage.setItem(NEURAL_MIGRATION_KEY, '1');
        migratedStyle = 'neural';
      }
    } catch {
      // ignore storage quota errors
    }
  }
  return {
    ...DEFAULT_SETTINGS,
    ...parsed,
    reactorStyle: migratedStyle ?? DEFAULT_SETTINGS.reactorStyle,
    ambientHum: false, // Never auto-play audio before a user gesture
    customWakeWords:
      Array.isArray(parsed.customWakeWords) && parsed.customWakeWords.length > 0
        ? parsed.customWakeWords.filter(
            (item): item is string => typeof item === 'string' && item.trim().length >= 2
          )
        : DEFAULT_SETTINGS.customWakeWords,
    worldClocks:
      Array.isArray(parsed.worldClocks) && parsed.worldClocks.length > 0
        ? parsed.worldClocks
        : DEFAULT_WORLD_CLOCKS,
  };
}

function loadSavedTimers(): JarvisTimer[] {
  const list = readStorage<JarvisTimer[]>(STORAGE_KEYS.timers, []);
  if (!Array.isArray(list)) return [];
  const now = Date.now();
  return list
    .filter((t) => t && typeof t.id === 'string' && typeof t.totalMs === 'number')
    .map((t) => {
      if (t.status === 'running' && typeof t.endAt === 'number') {
        const rem = t.endAt - now;
        if (rem <= 0) {
          return { ...t, remainingMs: 0, endAt: null, status: 'paused' as const };
        }
        return { ...t, remainingMs: rem };
      }
      return t.status === 'ringing' ? { ...t, status: 'paused' as const } : t;
    });
}

function formatNowTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function getLocalDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const RAIL_COLOR: Record<ReactorTheme, string> = {
  crimson: '#ff2130',
  overdrive: '#ff5e1f',
  gold: '#f5a623',
  cobalt: '#38bdf8',
  stealth: '#a81826',
};

const STAGE_BG_BY_THEME: Record<ReactorTheme, string> = {
  crimson:
    'bg-[radial-gradient(circle_at_50%_46%,rgba(190,14,26,0.18),rgba(4,1,3,0)_62%)]',
  overdrive:
    'bg-[radial-gradient(circle_at_50%_46%,rgba(220,64,18,0.22),rgba(4,1,3,0)_62%)]',
  gold: 'bg-[radial-gradient(circle_at_50%_46%,rgba(195,126,18,0.16),rgba(4,1,3,0)_62%)]',
  cobalt:
    'bg-[radial-gradient(circle_at_50%_46%,rgba(28,142,210,0.17),rgba(4,1,3,0)_62%)]',
  stealth:
    'bg-[radial-gradient(circle_at_50%_46%,rgba(110,10,18,0.12),rgba(4,1,3,0)_58%)]',
};

export default function App() {
  const [settings, setSettings] = useState<JarvisSettings>(loadSavedSettings);
  const [assistantState, setAssistantState] = useState<AssistantState>('idle');
  const [isMicEnabled, setIsMicEnabled] = useState(false);
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [caption, setCaption] = useState<string>('How can I help you today?');
  const [interimText, setInterimText] = useState<string>('');
  const [inputText, setInputText] = useState<string>('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [noticeText, setNoticeText] = useState<string | null>(null);
  const [pulseToken, setPulseToken] = useState<number>(0);
  const [spinBoostToken, setSpinBoostToken] = useState<number>(0);
  const [activeSpeakingId, setActiveSpeakingId] = useState<string | null>(null);
  const [isTestingVoice, setIsTestingVoice] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<PanelTab>('transcript');
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [followUpProgress, setFollowUpProgress] = useState<number>(0);
  const [followUpSeconds, setFollowUpSeconds] = useState<number>(0);
  const [thinkingSecs, setThinkingSecs] = useState<number>(0);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [exportedFeedback, setExportedFeedback] = useState<boolean>(false);
  const [cameraModalOpen, setCameraModalOpen] = useState<boolean>(false);
  const [handTrackingEnabled, setHandTrackingEnabled] = useState<boolean>(false);
  const [matrixMode, setMatrixMode] = useState<boolean>(false);
  const [analysis, setAnalysis] = useState<ConclusionAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [activeConclusionIndex, setActiveConclusionIndex] = useState<number | null>(1);
  const [fishConfigured, setFishConfigured] = useState<boolean>(false);
  const [nowDate, setNowDate] = useState<Date>(() => new Date());
  const handPoseRef = useRef<HandPoseState>(createInitialHandPose());
  const matrixModeRef = useRef<boolean>(false);
  const latestInterimRef = useRef<string>('');

  useEffect(() => {
    matrixModeRef.current = matrixMode;
  }, [matrixMode]);

  useEffect(() => {
    let active = true;
    fetch('/api/jarvis/voice-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { fishConfigured?: boolean; defaultFishVoiceId?: string } | null) => {
        if (!active || !data) return;
        setFishConfigured(Boolean(data.fishConfigured));
        if (data.defaultFishVoiceId) {
          setSettings((prev) =>
            prev.fishVoiceId ? prev : { ...prev, fishVoiceId: data.defaultFishVoiceId || '' }
          );
        }
      })
      .catch(() => {
        // leave false on transient error
      });
    return () => {
      active = false;
    };
  }, []);

  // J.A.R.V.I.S. Facilities State
  const [timers, setTimers] = useState<JarvisTimer[]>(loadSavedTimers);
  const [alarms, setAlarms] = useState<JarvisAlarm[]>(() =>
    readStorage<JarvisAlarm[]>(STORAGE_KEYS.alarms, []).map((a) => ({ ...a, ringing: false }))
  );
  const [stopwatchBaseMs, setStopwatchBaseMs] = useState<number>(0);
  const [stopwatchStartedAt, setStopwatchStartedAt] = useState<number | null>(null);
  const [stopwatchDisplayMs, setStopwatchDisplayMs] = useState<number>(0);
  const [stopwatchLaps, setStopwatchLaps] = useState<number[]>([]);
  const [tasks, setTasks] = useState<JarvisTask[]>(() =>
    readStorage<JarvisTask[]>(STORAGE_KEYS.tasks, [])
  );
  const [notes, setNotes] = useState<JarvisNote[]>(() =>
    readStorage<JarvisNote[]>(STORAGE_KEYS.notes, [])
  );
  const [calcHistory, setCalcHistory] = useState<CalcHistoryItem[]>(() =>
    readStorage<CalcHistoryItem[]>(STORAGE_KEYS.calc, [])
  );
  const [weather, setWeather] = useState<WeatherSnapshot | null>(() =>
    readStorage<WeatherSnapshot | null>(STORAGE_KEYS.weather, null)
  );
  const [diagnostics, setDiagnostics] = useState<DeviceDiagnostics>(() => ({
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    connectionType: null,
    batteryPercent: null,
    batteryCharging: null,
    cpuCores:
      typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : null,
    memoryGb:
      typeof navigator !== 'undefined' &&
      typeof (navigator as unknown as { deviceMemory?: number }).deviceMemory === 'number'
        ? (navigator as unknown as { deviceMemory: number }).deviceMemory
        : null,
    screen:
      typeof window !== 'undefined' ? `${window.screen.width} × ${window.screen.height}` : 'Unknown',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }));

  // Refs to prevent stale closures inside Web Speech, timer ticks & audio callbacks
  const settingsRef = useRef<JarvisSettings>(settings);
  const stateRef = useRef<AssistantState>(assistantState);
  const messagesRef = useRef<TranscriptMessage[]>(messages);
  const timersRef = useRef<JarvisTimer[]>(timers);
  const alarmsRef = useRef<JarvisAlarm[]>(alarms);
  const tasksRef = useRef<JarvisTask[]>(tasks);
  const notesRef = useRef<JarvisNote[]>(notes);
  const weatherRef = useRef<WeatherSnapshot | null>(weather);
  const diagnosticsRef = useRef<DeviceDiagnostics>(diagnostics);
  const stopwatchDisplayRef = useRef<number>(stopwatchDisplayMs);
  const stopwatchRunningRef = useRef<boolean>(stopwatchStartedAt !== null);
  const stopwatchLapsRef = useRef<number[]>(stopwatchLaps);

  const shouldListenRef = useRef<boolean>(false);
  const isProcessingRef = useRef<boolean>(false);
  const isSpeakingRef = useRef<boolean>(false);
  const isFollowUpAwakeRef = useRef<boolean>(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const silenceSubmitTimerRef = useRef<number | null>(null);
  const restartAttemptsRef = useRef<number>(0);
  const awakeDeadlineRef = useRef<number>(0);
  const awakeDurationRef = useRef<number>(AWAKE_TIMEOUT_MS);
  const awakeIntervalRef = useRef<number | null>(null);
  const interimWakeFlashedRef = useRef<boolean>(false);
  const lastSubmittedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const inputRef = useRef<HTMLInputElement | null>(null);
  const blobCacheRef = useRef<Map<string, Blob>>(new Map());
  const startRecognitionRef = useRef<() => void>(() => {});
  const announceAlertRef = useRef<(text: string) => void>(() => {});

  // Live header clock tick
  useEffect(() => {
    const id = window.setInterval(() => setNowDate(new Date()), 5000);
    return () => window.clearInterval(id);
  }, []);

  // Elapsed seconds indicator while thinking so replies never feel frozen
  useEffect(() => {
    if (assistantState !== 'thinking') {
      setThinkingSecs(0);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      setThinkingSecs(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [assistantState]);

  useEffect(() => {
    settingsRef.current = settings;
    try {
      window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // ignore quota
    }
  }, [settings]);

  useEffect(() => {
    stateRef.current = assistantState;
  }, [assistantState]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    timersRef.current = timers;
    try {
      window.localStorage.setItem(STORAGE_KEYS.timers, JSON.stringify(timers));
    } catch {
      // ignore
    }
  }, [timers]);

  useEffect(() => {
    alarmsRef.current = alarms;
    try {
      window.localStorage.setItem(STORAGE_KEYS.alarms, JSON.stringify(alarms));
    } catch {
      // ignore
    }
  }, [alarms]);

  useEffect(() => {
    tasksRef.current = tasks;
    try {
      window.localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(tasks));
    } catch {
      // ignore
    }
  }, [tasks]);

  useEffect(() => {
    notesRef.current = notes;
    try {
      window.localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(notes));
    } catch {
      // ignore
    }
  }, [notes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.calc, JSON.stringify(calcHistory.slice(0, 20)));
    } catch {
      // ignore
    }
  }, [calcHistory]);

  useEffect(() => {
    weatherRef.current = weather;
    try {
      window.localStorage.setItem(STORAGE_KEYS.weather, JSON.stringify(weather));
    } catch {
      // ignore
    }
  }, [weather]);

  useEffect(() => {
    diagnosticsRef.current = diagnostics;
  }, [diagnostics]);

  useEffect(() => {
    stopwatchDisplayRef.current = stopwatchDisplayMs;
  }, [stopwatchDisplayMs]);

  useEffect(() => {
    stopwatchRunningRef.current = stopwatchStartedAt !== null;
  }, [stopwatchStartedAt]);

  useEffect(() => {
    stopwatchLapsRef.current = stopwatchLaps;
  }, [stopwatchLaps]);

  // Ambient reactor hum synchronization
  useEffect(() => {
    audioEngine.setAmbientHum(settings.ambientHum);
  }, [settings.ambientHum]);

  // Real browser device diagnostics (battery + online/network)
  useEffect(() => {
    const syncNetwork = () => {
      const conn = (navigator as unknown as { connection?: { effectiveType?: string } })
        .connection;
      setDiagnostics((prev) => ({
        ...prev,
        online: navigator.onLine,
        connectionType: conn?.effectiveType ?? prev.connectionType,
      }));
    };
    syncNetwork();
    window.addEventListener('online', syncNetwork);
    window.addEventListener('offline', syncNetwork);

    let batteryObj: BatteryManagerLike | null = null;
    const syncBattery = () => {
      if (!batteryObj) return;
      setDiagnostics((prev) => ({
        ...prev,
        batteryPercent: Math.round(batteryObj!.level * 100),
        batteryCharging: batteryObj!.charging,
      }));
    };

    const getBattery = (navigator as unknown as { getBattery?: () => Promise<BatteryManagerLike> })
      .getBattery;
    if (typeof getBattery === 'function') {
      getBattery
        .call(navigator)
        .then((bat) => {
          batteryObj = bat;
          syncBattery();
          bat.addEventListener('levelchange', syncBattery);
          bat.addEventListener('chargingchange', syncBattery);
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('online', syncNetwork);
      window.removeEventListener('offline', syncNetwork);
      if (batteryObj) {
        batteryObj.removeEventListener('levelchange', syncBattery);
        batteryObj.removeEventListener('chargingchange', syncBattery);
      }
    };
  }, []);

  // Populate & rank Web Speech synthesis voices (deprioritizing generic Google TTS voices)
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) {
        setBrowserVoices(rankBrowserVoices(list));
      }
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, []);

  const triggerPulse = useCallback(() => {
    setPulseToken((n) => n + 1);
  }, []);

  const clearSilenceSubmitTimer = useCallback(() => {
    if (silenceSubmitTimerRef.current !== null) {
      window.clearTimeout(silenceSubmitTimerRef.current);
      silenceSubmitTimerRef.current = null;
    }
  }, []);

  // Live countdown timer engine
  useEffect(() => {
    const hasRunning = timers.some((t) => t.status === 'running');
    if (!hasRunning) return;

    const id = window.setInterval(() => {
      const now = Date.now();
      const finishedLabels: string[] = [];

      setTimers((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          if (t.status !== 'running' || t.endAt === null) return t;
          const remaining = Math.max(0, t.endAt - now);
          if (remaining === 0) {
            changed = true;
            finishedLabels.push(t.label);
            return { ...t, remainingMs: 0, endAt: null, status: 'ringing' as const };
          }
          if (Math.ceil(remaining / 200) !== Math.ceil(t.remainingMs / 200)) {
            changed = true;
            return { ...t, remainingMs: remaining };
          }
          return t;
        });
        return changed ? next : prev;
      });

      if (finishedLabels.length > 0) {
        triggerPulse();
        if (settingsRef.current.soundChimes) {
          audioEngine.startAlarmLoop();
        }
        const honorific =
          settingsRef.current.formOfAddress === 'maam'
            ? "ma'am"
            : settingsRef.current.formOfAddress === 'none'
            ? ''
            : 'sir';
        const labelText = finishedLabels.join(' and ');
        const announcement = honorific
          ? `Pardon the interruption, ${honorific}. Your ${labelText} has concluded.`
          : `Pardon the interruption. Your ${labelText} has concluded.`;
        announceAlertRef.current(announcement);
      }
    }, 200);

    return () => window.clearInterval(id);
  }, [timers, triggerPulse]);

  // Live alarm clock monitor
  useEffect(() => {
    const hasEnabled = alarms.some((a) => a.enabled);
    if (!hasEnabled) return;

    const id = window.setInterval(() => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(
        2,
        '0'
      )}`;
      const dateKey = getLocalDateKey(now);
      const triggered: JarvisAlarm[] = [];

      setAlarms((prev) => {
        let changed = false;
        const next = prev.map((a) => {
          if (a.enabled && a.time24 === hhmm && a.lastTriggeredDate !== dateKey && !a.ringing) {
            changed = true;
            triggered.push(a);
            return { ...a, lastTriggeredDate: dateKey, ringing: true };
          }
          return a;
        });
        return changed ? next : prev;
      });

      if (triggered.length > 0) {
        triggerPulse();
        if (settingsRef.current.soundChimes) {
          audioEngine.startAlarmLoop();
        }
        const honorific =
          settingsRef.current.formOfAddress === 'maam'
            ? "ma'am"
            : settingsRef.current.formOfAddress === 'none'
            ? ''
            : 'sir';
        const first = triggered[0];
        const announcement = honorific
          ? `Excuse me, ${honorific}. It is ${first.time24}, time for your ${first.label} alarm.`
          : `It is ${first.time24}, time for your ${first.label} alarm.`;
        announceAlertRef.current(announcement);
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [alarms, triggerPulse]);

  // Precision stopwatch tick
  useEffect(() => {
    if (stopwatchStartedAt === null) return;
    const id = window.setInterval(() => {
      setStopwatchDisplayMs(stopwatchBaseMs + (Date.now() - stopwatchStartedAt));
    }, 45);
    return () => window.clearInterval(id);
  }, [stopwatchBaseMs, stopwatchStartedAt]);

  // Facility helpers
  const createTimer = useCallback(
    (durationSeconds: number, label: string) => {
      const totalMs = Math.min(86400, Math.max(1, Math.round(durationSeconds))) * 1000;
      const now = Date.now();
      const next: JarvisTimer = {
        id: makeId(),
        label: label.trim() || 'Timer',
        totalMs,
        remainingMs: totalMs,
        endAt: now + totalMs,
        status: 'running',
        createdAt: now,
      };
      setTimers((prev) => [next, ...prev]);
      audioEngine.ensureContext();
      triggerPulse();
    },
    [triggerPulse]
  );

  const toggleTimer = useCallback((id: string) => {
    const now = Date.now();
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== id || t.status === 'ringing') return t;
        if (t.status === 'running') {
          const rem = t.endAt !== null ? Math.max(0, t.endAt - now) : t.remainingMs;
          return { ...t, remainingMs: rem, endAt: null, status: 'paused' };
        }
        return { ...t, endAt: now + t.remainingMs, status: 'running' };
      })
    );
  }, []);

  const resetTimer = useCallback((id: string) => {
    setTimers((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, remainingMs: t.totalMs, endAt: null, status: 'paused' } : t
      )
    );
  }, []);

  const deleteTimer = useCallback((id: string) => {
    setTimers((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (!next.some((t) => t.status === 'ringing') && !alarmsRef.current.some((a) => a.ringing)) {
        audioEngine.stopAlarmLoop();
      }
      return next;
    });
  }, []);

  const dismissRinging = useCallback(() => {
    audioEngine.stopAlarmLoop();
    setTimers((prev) => prev.filter((t) => t.status !== 'ringing'));
    setAlarms((prev) => prev.map((a) => (a.ringing ? { ...a, ringing: false } : a)));
  }, []);

  const createAlarm = useCallback((time24: string, label: string) => {
    const next: JarvisAlarm = {
      id: makeId(),
      time24,
      label: label.trim() || 'Alarm',
      enabled: true,
      ringing: false,
    };
    setAlarms((prev) => [...prev, next].sort((a, b) => a.time24.localeCompare(b.time24)));
  }, []);

  const toggleAlarm = useCallback((id: string) => {
    setAlarms((prev) =>
      prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled, ringing: false } : a))
    );
  }, []);

  const deleteAlarm = useCallback((id: string) => {
    setAlarms((prev) => {
      const next = prev.filter((a) => a.id !== id);
      if (!next.some((a) => a.ringing) && !timersRef.current.some((t) => t.status === 'ringing')) {
        audioEngine.stopAlarmLoop();
      }
      return next;
    });
  }, []);

  const handleStopwatchAction = useCallback(
    (action: 'start' | 'pause' | 'lap' | 'reset') => {
      const now = Date.now();
      if (action === 'start') {
        if (stopwatchStartedAt === null) {
          setStopwatchStartedAt(now);
        }
      } else if (action === 'pause') {
        if (stopwatchStartedAt !== null) {
          const total = stopwatchBaseMs + (now - stopwatchStartedAt);
          setStopwatchBaseMs(total);
          setStopwatchDisplayMs(total);
          setStopwatchStartedAt(null);
        }
      } else if (action === 'lap') {
        const current =
          stopwatchStartedAt !== null
            ? stopwatchBaseMs + (now - stopwatchStartedAt)
            : stopwatchBaseMs;
        if (current > 0) {
          setStopwatchLaps((prev) => [current, ...prev].slice(0, 50));
        }
      } else if (action === 'reset') {
        setStopwatchStartedAt(null);
        setStopwatchBaseMs(0);
        setStopwatchDisplayMs(0);
        setStopwatchLaps([]);
      }
    },
    [stopwatchBaseMs, stopwatchStartedAt]
  );

  const addTask = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setTasks((prev) => [
      { id: makeId(), text: clean, done: false, createdAt: formatNowTime() },
      ...prev,
    ]);
  }, []);

  const toggleTask = useCallback((id: string) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  }, []);

  const deleteTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearDoneTasks = useCallback(() => {
    setTasks((prev) => prev.filter((t) => !t.done));
  }, []);

  const addNote = useCallback((title: string, content: string) => {
    const clean = content.trim();
    if (!clean) return;
    setNotes((prev) => [
      {
        id: makeId(),
        title: title.trim() || 'Quick note',
        content: clean,
        createdAt: formatNowTime(),
      },
      ...prev,
    ]);
  }, []);

  const deleteNote = useCallback((id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const fetchWeatherDirect = useCallback(async (city: string) => {
    const res = await fetch(`/api/jarvis/weather?location=${encodeURIComponent(city)}`);
    const data = (await res.json()) as { weather?: WeatherSnapshot; error?: string };
    if (!res.ok || !data.weather) {
      throw new Error(data.error || 'Could not load weather for that city.');
    }
    setWeather(data.weather);
  }, []);

  const runCalculationDirect = useCallback(async (expression: string) => {
    const res = await fetch('/api/jarvis/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expression }),
    });
    const data = (await res.json()) as {
      calculation?: { expression: string; result: string };
      error?: string;
    };
    if (!res.ok || !data.calculation) {
      throw new Error(data.error || 'Invalid mathematical expression.');
    }
    const item: CalcHistoryItem = {
      id: makeId(),
      expression: data.calculation.expression,
      result: data.calculation.result,
      timestamp: formatNowTime(),
    };
    setCalcHistory((prev) => [item, ...prev].slice(0, 20));
  }, []);

  const clearAwakeTimer = useCallback(() => {
    if (awakeIntervalRef.current !== null) {
      window.clearInterval(awakeIntervalRef.current);
      awakeIntervalRef.current = null;
    }
    awakeDeadlineRef.current = 0;
    isFollowUpAwakeRef.current = false;
    setFollowUpProgress(0);
    setFollowUpSeconds(0);
  }, []);

  const stopRecognitionInstance = useCallback(() => {
    clearSilenceSubmitTimer();
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const rec = recognitionRef.current;
    if (rec) {
      recognitionRef.current = null;
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
  }, [clearSilenceSubmitTimer]);

  const enterAwakeWindow = useCallback(
    (
      durationMs: number,
      options?: { isFollowUp?: boolean; playChime?: boolean; promptText?: string }
    ) => {
      clearAwakeTimer();
      isFollowUpAwakeRef.current = Boolean(options?.isFollowUp);
      awakeDurationRef.current = durationMs;
      awakeDeadlineRef.current = performance.now() + durationMs;
      setFollowUpProgress(1);
      setFollowUpSeconds(Math.ceil(durationMs / 1000));
      setAssistantState('awake');
      stateRef.current = 'awake';

      if (options?.playChime) {
        audioEngine.playWakeChime(settingsRef.current.soundChimes);
      }
      if (options?.promptText) {
        setCaption(options.promptText);
      }
      triggerPulse();

      awakeIntervalRef.current = window.setInterval(() => {
        const remaining = awakeDeadlineRef.current - performance.now();
        if (remaining <= 0) {
          clearAwakeTimer();
          if (stateRef.current === 'awake' && shouldListenRef.current) {
            setAssistantState('listening');
            stateRef.current = 'listening';
            setInterimText('');
            setCaption('Say “Jarvis” or tap the mic.');
          }
        } else {
          setFollowUpProgress(Math.max(0, remaining / awakeDurationRef.current));
          setFollowUpSeconds(remaining / 1000);
        }
      }, 60);
    },
    [clearAwakeTimer, triggerPulse]
  );

  const resumeListeningAfterOutput = useCallback(
    (allowFollowUp: boolean) => {
      if (!shouldListenRef.current) {
        setAssistantState('idle');
        stateRef.current = 'idle';
        return;
      }

      const cur = settingsRef.current;
      if (allowFollowUp && cur.followUpWindow && cur.listeningMode === 'wake') {
        enterAwakeWindow(FOLLOWUP_TIMEOUT_MS, {
          isFollowUp: true,
          playChime: false,
          promptText: 'Listening for a follow-up…',
        });
      } else {
        setAssistantState('listening');
        stateRef.current = 'listening';
        setCaption(
          cur.listeningMode === 'direct'
            ? 'Speak anytime, I am listening.'
            : 'Say “Jarvis” or “Hey Jarvis”.'
        );
      }
      window.setTimeout(() => {
        if (shouldListenRef.current && !isProcessingRef.current && !isSpeakingRef.current) {
          startRecognitionRef.current();
        }
      }, 180);
    },
    [enterAwakeWindow]
  );

  const speakResponse = useCallback(
    async (
      text: string,
      messageId: string | null,
      options?: { allowFollowUp?: boolean; cachedBlob?: Blob }
    ): Promise<'studio' | 'fish' | 'browser' | null> => {
      const cur = settingsRef.current;
      if (cur.muteOutput) {
        resumeListeningAfterOutput(Boolean(options?.allowFollowUp));
        return null;
      }

      stopRecognitionInstance();
      audioEngine.stopSpeech();
      isSpeakingRef.current = true;
      setActiveSpeakingId(messageId);
      setAssistantState('speaking');
      stateRef.current = 'speaking';
      setInterimText('');
      setCaption(text);
      setNoticeText(null);

      let usedEngine: 'studio' | 'fish' | 'browser' = cur.voiceEngine;

      try {
        if (cur.voiceEngine === 'fish') {
          let blob = options?.cachedBlob;
          if (!blob) {
            try {
              const synthResult = await audioEngine.synthesizeFishAudio(text, {
                referenceId: cur.fishVoiceId,
                model: cur.fishModel,
              });
              blob = synthResult.blob;
              if (messageId) {
                blobCacheRef.current.set(messageId, blob);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === messageId
                      ? { ...m, voiceUsed: 'fish', audioUrl: synthResult.url }
                      : m
                  )
                );
              }
            } catch (fishErr) {
              const isAbort = fishErr instanceof DOMException && fishErr.name === 'AbortError';
              if (isAbort || !isSpeakingRef.current) throw fishErr;
              // Fall back smoothly to OG Studio WAV so J.A.R.V.I.S. always speaks
              usedEngine = 'studio';
              const reason =
                fishErr instanceof Error && fishErr.message
                  ? fishErr.message
                  : 'Fish Audio unavailable';
              setNoticeText(`${reason} — using OG Studio voice.`);
              const fallbackRes = await audioEngine.synthesizeStudioAudio(text, cur.studioVoice);
              blob = fallbackRes.blob;
              if (messageId) {
                blobCacheRef.current.set(messageId, blob);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === messageId
                      ? { ...m, voiceUsed: 'studio', audioUrl: fallbackRes.url }
                      : m
                  )
                );
              }
            }
          }
          if (!isSpeakingRef.current) return usedEngine;
          await audioEngine.playAudioBufferFromBlob(blob, {
            rate: cur.speechRate,
            vocalResonance: cur.vocalResonance,
            dsp: cur.voiceDsp,
          });
        } else if (cur.voiceEngine === 'studio') {
          let blob = options?.cachedBlob;
          if (!blob) {
            const synthResult = await audioEngine.synthesizeStudioAudio(text, cur.studioVoice);
            blob = synthResult.blob;
            if (messageId) {
              blobCacheRef.current.set(messageId, blob);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === messageId
                    ? { ...m, voiceUsed: 'studio', audioUrl: synthResult.url }
                    : m
                )
              );
            }
          }
          if (!isSpeakingRef.current) return 'studio';
          await audioEngine.playAudioBufferFromBlob(blob, {
            rate: cur.speechRate,
            vocalResonance: cur.vocalResonance,
            dsp: cur.voiceDsp,
          });
        } else {
          if (messageId) {
            setMessages((prev) =>
              prev.map((m) => (m.id === messageId ? { ...m, voiceUsed: 'browser' } : m))
            );
          }
          await audioEngine.speakWithBrowserVoice(text, {
            preferredURI: cur.browserVoiceURI,
            rate: cur.speechRate,
            pitch: cur.speechPitch,
          });
        }
      } catch (err) {
        const isAbort = err instanceof DOMException && err.name === 'AbortError';
        if (!isAbort && isSpeakingRef.current) {
          usedEngine = 'browser';
          setNoticeText('OG studio voice busy — played with local OS voice.');
          if (messageId) {
            setMessages((prev) =>
              prev.map((m) => (m.id === messageId ? { ...m, voiceUsed: 'browser' } : m))
            );
          }
          await audioEngine.speakWithBrowserVoice(text, {
            preferredURI: cur.browserVoiceURI,
            rate: cur.speechRate,
            pitch: cur.speechPitch,
          });
        }
      } finally {
        const wasInterrupted = !isSpeakingRef.current;
        isSpeakingRef.current = false;
        setActiveSpeakingId(null);
        setIsTestingVoice(false);
        if (!wasInterrupted) {
          resumeListeningAfterOutput(Boolean(options?.allowFollowUp));
        }
      }

      return usedEngine;
    },
    [resumeListeningAfterOutput, stopRecognitionInstance]
  );

  // Wire spoken timer/alarm alerts
  useEffect(() => {
    announceAlertRef.current = (announcement: string) => {
      const id = makeId();
      setMessages((prev) => [
        ...prev,
        {
          id,
          role: 'model',
          text: announcement,
          timestamp: formatNowTime(),
          trigger: 'alert',
        },
      ]);
      setCaption(announcement);
      if (!isProcessingRef.current && !settingsRef.current.muteOutput) {
        void speakResponse(announcement, id, { allowFollowUp: false });
      }
    };
  }, [speakResponse]);

  const handleClearTranscript = useCallback(() => {
    for (const msg of messagesRef.current) {
      if (msg.audioUrl) {
        URL.revokeObjectURL(msg.audioUrl);
      }
    }
    blobCacheRef.current.clear();
    setMessages([]);
    setNoticeText(null);
    if (!isMicEnabled) {
      setCaption('How can I help you today?');
    }
  }, [isMicEnabled]);

  const applyServerActions = useCallback(
    (actions: JarvisActionRecord[]) => {
      for (const act of actions) {
        const p = act.payload;
        switch (act.type) {
          case 'set_timer': {
            const dur = Number(p.durationSeconds) || 60;
            const label = typeof p.label === 'string' ? p.label : 'Timer';
            createTimer(dur, label);
            break;
          }
          case 'manage_timer': {
            const sub = String(p.action || '').toLowerCase();
            const label = String(p.label || '').toLowerCase();
            const now = Date.now();
            if (sub === 'dismiss_ringing') {
              dismissRinging();
            } else if (sub === 'cancel_all') {
              audioEngine.stopAlarmLoop();
              setTimers([]);
            } else {
              setTimers((prev) => {
                const matchIdx = label
                  ? prev.findIndex((t) => t.label.toLowerCase().includes(label))
                  : 0;
                if (matchIdx === -1 || !prev[matchIdx]) return prev;
                if (sub === 'cancel') {
                  return prev.filter((_, i) => i !== matchIdx);
                }
                return prev.map((t, i) => {
                  if (i !== matchIdx) return t;
                  if (sub === 'pause' && t.status === 'running') {
                    const rem = t.endAt !== null ? Math.max(0, t.endAt - now) : t.remainingMs;
                    return { ...t, remainingMs: rem, endAt: null, status: 'paused' };
                  }
                  if (sub === 'resume' && t.status === 'paused') {
                    return { ...t, endAt: now + t.remainingMs, status: 'running' };
                  }
                  return t;
                });
              });
            }
            break;
          }
          case 'set_alarm': {
            const time24 = String(p.time24 || '');
            const label = typeof p.label === 'string' ? p.label : 'Alarm';
            if (/^\d{2}:\d{2}$/.test(time24)) {
              createAlarm(time24, label);
            }
            break;
          }
          case 'cancel_alarm': {
            const all = Boolean(p.all);
            const label = String(p.label || '').toLowerCase();
            if (all) {
              setAlarms([]);
            } else if (label) {
              setAlarms((prev) =>
                prev.filter(
                  (a) => !a.label.toLowerCase().includes(label) && !a.time24.includes(label)
                )
              );
            } else {
              setAlarms((prev) => prev.slice(1));
            }
            break;
          }
          case 'control_stopwatch': {
            const sub = String(p.action || '').toLowerCase();
            if (sub === 'start' || sub === 'pause' || sub === 'lap' || sub === 'reset') {
              handleStopwatchAction(sub);
            }
            break;
          }
          case 'manage_task': {
            const sub = String(p.action || '').toLowerCase();
            const text = typeof p.text === 'string' ? p.text.trim() : '';
            if (sub === 'add' && text) {
              addTask(text);
            } else if (sub === 'complete' && text) {
              const lower = text.toLowerCase();
              setTasks((prev) =>
                prev.map((t) => (t.text.toLowerCase().includes(lower) ? { ...t, done: true } : t))
              );
            } else if (sub === 'remove' && text) {
              const lower = text.toLowerCase();
              setTasks((prev) => prev.filter((t) => !t.text.toLowerCase().includes(lower)));
            } else if (sub === 'clear_completed') {
              clearDoneTasks();
            }
            break;
          }
          case 'add_note': {
            const title = typeof p.title === 'string' ? p.title : 'Quick note';
            const content = typeof p.content === 'string' ? p.content : '';
            if (content) addNote(title, content);
            break;
          }
          case 'control_interface': {
            if (typeof p.reactorTheme === 'string') {
              setSettings((prev) => ({
                ...prev,
                reactorTheme: p.reactorTheme as ReactorTheme,
              }));
              triggerPulse();
            }
            if (typeof p.ambientHum === 'boolean') {
              setSettings((prev) => ({ ...prev, ambientHum: Boolean(p.ambientHum) }));
            }
            if (typeof p.muteOutput === 'boolean') {
              setSettings((prev) => ({ ...prev, muteOutput: Boolean(p.muteOutput) }));
            }
            if (
              p.openTab === 'transcript' ||
              p.openTab === 'tools' ||
              p.openTab === 'voice'
            ) {
              setActiveTab(p.openTab);
            }
            if (p.clearTranscript === true) {
              handleClearTranscript();
            }
            if (p.openCamera === true) {
              setCameraModalOpen(true);
            }
            if (typeof p.handTracking === 'boolean') {
              setHandTrackingEnabled(Boolean(p.handTracking));
            }
            if (typeof p.copyText === 'string' && p.copyText.trim()) {
              navigator.clipboard?.writeText(p.copyText).catch(() => {});
              setNoticeText('Copied requested text to clipboard.');
            }
            break;
          }
        }
      }
    },
    [
      addNote,
      addTask,
      clearDoneTasks,
      createAlarm,
      createTimer,
      dismissRinging,
      handleClearTranscript,
      handleStopwatchAction,
      triggerPulse,
    ]
  );

  const runConclusionAnalysis = useCallback(
    async (rawQuestion: string, trigger: TranscriptMessage['trigger'] = 'text') => {
      const cleaned = rawQuestion.trim();
      if (!cleaned) return;
      if (isProcessingRef.current) return;

      setErrorBanner(null);
      setNoticeText(null);
      clearAwakeTimer();
      clearSilenceSubmitTimer();
      audioEngine.stopSpeech();
      isSpeakingRef.current = false;
      setActiveSpeakingId(null);
      setIsTestingVoice(false);
      stopRecognitionInstance();

      isProcessingRef.current = true;
      setIsAnalyzing(true);
      setActiveTab('matrix');
      setInterimText('');
      setAssistantState('thinking');
      stateRef.current = 'thinking';
      setCaption('Mapping all possible conclusions…');
      audioEngine.playCommandSent(settingsRef.current.soundChimes);
      triggerPulse();
      setSpinBoostToken((n) => n + 1);

      const userMsg: TranscriptMessage = {
        id: makeId(),
        role: 'user',
        text: cleaned,
        timestamp: formatNowTime(),
        trigger,
      };
      const historyPayload = messagesRef.current.slice(-6).map((m) => ({
        role: m.role,
        text: m.text,
      }));
      setMessages((prev) => [...prev, userMsg]);

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);

      try {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const clientTime = new Date().toLocaleString([], {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });

        const response = await fetch('/api/jarvis/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            question: cleaned,
            history: historyPayload,
            clientTime,
            timezone,
            formOfAddress: settingsRef.current.formOfAddress,
            reasoningLens: settingsRef.current.reasoningLens,
          }),
        });

        const data = await safeReadJson<{
          analysis?: ConclusionAnalysis;
          error?: string;
        }>(response);

        if (!response.ok || !data.analysis) {
          throw new Error(data.error || `Analysis failed with status ${response.status}.`);
        }

        const result = data.analysis;
        setAnalysis(result);
        setActiveConclusionIndex(result.conclusions[0]?.index ?? null);
        triggerPulse();

        const replyId = makeId();
        const topSummary = result.conclusions
          .slice(0, 3)
          .map((c) => `#${c.index} ${c.title} (${c.probability}%)`);
        const jarvisMsg: TranscriptMessage = {
          id: replyId,
          role: 'model',
          text: result.spokenReply,
          timestamp: formatNowTime(),
          actions: [`Matrix: ${result.conclusions.length} conclusions`, ...topSummary],
        };
        setMessages((prev) => [...prev, jarvisMsg]);

        isProcessingRef.current = false;
        setIsAnalyzing(false);

        await speakResponse(result.spokenReply, replyId, {
          allowFollowUp: shouldListenRef.current,
        });
      } catch (err) {
        isProcessingRef.current = false;
        setIsAnalyzing(false);
        const isTimeout = err instanceof DOMException && err.name === 'AbortError';
        const message = isTimeout
          ? 'The conclusion matrix took too long. Please try again.'
          : err instanceof Error
          ? err.message
          : 'Unable to compute conclusions right now.';
        setErrorBanner(message);
        setAssistantState('error');
        stateRef.current = 'error';
        setCaption('Unable to complete that analysis.');
        window.setTimeout(() => {
          if (stateRef.current === 'error') {
            if (shouldListenRef.current) {
              setAssistantState('listening');
              stateRef.current = 'listening';
              startRecognitionRef.current();
            } else {
              setAssistantState('idle');
              stateRef.current = 'idle';
            }
          }
        }, 2600);
      } finally {
        window.clearTimeout(timeoutId);
      }
    },
    [
      clearAwakeTimer,
      clearSilenceSubmitTimer,
      speakResponse,
      stopRecognitionInstance,
      triggerPulse,
    ]
  );

  const sendCommand = useCallback(
    async (
      rawText: string,
      trigger: TranscriptMessage['trigger'],
      imagePayload?: { mimeType: string; data: string; previewUrl: string }
    ) => {
      const cleaned = rawText.trim();
      if (!cleaned && !imagePayload) return;
      if (isProcessingRef.current) return;

      if (!imagePayload && (matrixModeRef.current || isMultiConclusionQuery(cleaned))) {
        await runConclusionAnalysis(cleaned, trigger);
        return;
      }

      const now = Date.now();
      if (
        !imagePayload &&
        lastSubmittedRef.current.text.toLowerCase() === cleaned.toLowerCase() &&
        now - lastSubmittedRef.current.at < 1800
      ) {
        return;
      }
      if (!imagePayload) {
        lastSubmittedRef.current = { text: cleaned, at: now };
      }

      setErrorBanner(null);
      setNoticeText(null);
      clearAwakeTimer();
      clearSilenceSubmitTimer();
      audioEngine.stopSpeech();
      isSpeakingRef.current = false;
      setActiveSpeakingId(null);
      setIsTestingVoice(false);
      stopRecognitionInstance();

      isProcessingRef.current = true;
      setInterimText('');
      setAssistantState('thinking');
      stateRef.current = 'thinking';
      setCaption(cleaned || 'Analyzing visual frame…');
      audioEngine.playCommandSent(settingsRef.current.soundChimes);
      triggerPulse();

      const userMsg: TranscriptMessage = {
        id: makeId(),
        role: 'user',
        text: cleaned || 'Analyze this visual snapshot.',
        timestamp: formatNowTime(),
        trigger: imagePayload ? 'vision' : trigger,
        imagePreview: imagePayload?.previewUrl,
      };

      const historyPayload = messagesRef.current.slice(-12).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      setMessages((prev) => [...prev, userMsg]);

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);

      try {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const clientTime = new Date().toLocaleString([], {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });

        const assistantContext = {
          reactorTheme: settingsRef.current.reactorTheme,
          ambientHum: settingsRef.current.ambientHum,
          timers: timersRef.current.map((t) => ({
            label: t.label,
            status: t.status,
            remainingFormatted: formatTimerMs(t.remainingMs),
          })),
          alarms: alarmsRef.current.map((a) => ({
            time24: a.time24,
            label: a.label,
            enabled: a.enabled,
          })),
          stopwatch: {
            running: stopwatchRunningRef.current,
            elapsedMs: stopwatchDisplayRef.current,
            formatted: formatStopwatchMs(stopwatchDisplayRef.current),
            lapCount: stopwatchLapsRef.current.length,
          },
          tasks: tasksRef.current.map((t) => ({ text: t.text, done: t.done })),
          notes: notesRef.current.slice(0, 6).map((n) => ({
            title: n.title,
            content: n.content,
          })),
          lastWeather: weatherRef.current,
          device: diagnosticsRef.current,
        };

        const response = await fetch('/api/jarvis/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: cleaned,
            history: historyPayload,
            clientTime,
            timezone,
            formOfAddress: settingsRef.current.formOfAddress,
            reasoningLens: settingsRef.current.reasoningLens,
            enableWebSearch: settingsRef.current.webSearchEnabled,
            assistantContext,
            image: imagePayload
              ? { mimeType: imagePayload.mimeType, data: imagePayload.data }
              : undefined,
          }),
        });

        const data = await safeReadJson<{
          reply?: string;
          error?: string;
          actions?: JarvisActionRecord[];
          sources?: GroundingSource[];
          weather?: WeatherSnapshot | null;
          calculations?: Array<{ expression: string; result: string }>;
        }>(response);
        if (!response.ok || !data.reply) {
          throw new Error(data.error || `Request failed with status ${response.status}.`);
        }

        const serverActions = Array.isArray(data.actions) ? data.actions : [];
        const didClearTranscript = serverActions.some(
          (a) => a.type === 'control_interface' && a.payload.clearTranscript === true
        );

        if (serverActions.length > 0) {
          applyServerActions(serverActions);
        }
        if (data.weather) {
          setWeather(data.weather);
        }
        if (Array.isArray(data.calculations) && data.calculations.length > 0) {
          const ts = formatNowTime();
          const newItems: CalcHistoryItem[] = data.calculations.map((c) => ({
            id: makeId(),
            expression: c.expression,
            result: c.result,
            timestamp: ts,
          }));
          setCalcHistory((prev) => [...newItems, ...prev].slice(0, 20));
        }

        const actionSummaries = serverActions
          .map((a) => a.summary)
          .filter((s) => typeof s === 'string' && s.length > 0);
        if (data.weather) {
          actionSummaries.push(
            `Weather: ${data.weather.location} (${data.weather.temperatureC}°C · ${data.weather.condition})`
          );
        }
        if (Array.isArray(data.calculations)) {
          for (const c of data.calculations) {
            actionSummaries.push(`${c.expression} = ${c.result}`);
          }
        }

        const replyId = makeId();
        const jarvisMsg: TranscriptMessage = {
          id: replyId,
          role: 'model',
          text: data.reply,
          timestamp: formatNowTime(),
          actions: actionSummaries.length > 0 ? actionSummaries : undefined,
          sources: Array.isArray(data.sources) && data.sources.length > 0 ? data.sources : undefined,
        };

        if (!didClearTranscript) {
          setMessages((prev) => [...prev, jarvisMsg]);
        } else {
          setMessages([jarvisMsg]);
        }
        isProcessingRef.current = false;

        await speakResponse(data.reply, replyId, { allowFollowUp: shouldListenRef.current });
      } catch (err) {
        isProcessingRef.current = false;
        const isTimeout = err instanceof DOMException && err.name === 'AbortError';
        const message = isTimeout
          ? 'The model took too long to respond. Please try again.'
          : err instanceof Error
          ? err.message
          : 'Unable to reach Gemini right now.';
        setErrorBanner(message);
        setAssistantState('error');
        stateRef.current = 'error';
        setCaption('Unable to complete that request.');

        window.setTimeout(() => {
          if (stateRef.current === 'error') {
            if (shouldListenRef.current) {
              setAssistantState('listening');
              stateRef.current = 'listening';
              startRecognitionRef.current();
            } else {
              setAssistantState('idle');
              stateRef.current = 'idle';
            }
          }
        }, 2600);
      } finally {
        window.clearTimeout(timeoutId);
      }
    },
    [
      applyServerActions,
      clearAwakeTimer,
      clearSilenceSubmitTimer,
      runConclusionAnalysis,
      speakResponse,
      stopRecognitionInstance,
      triggerPulse,
    ]
  );

  const startRecognition = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      shouldListenRef.current = false;
      setIsMicEnabled(false);
      setAssistantState('idle');
      setErrorBanner(
        'Voice recognition requires Chrome, Edge, or Safari. You can still type commands below.'
      );
      return;
    }

    stopRecognitionInstance();
    interimWakeFlashedRef.current = false;

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.lang = settingsRef.current.recognitionLang || 'en-US';

    rec.onstart = () => {
      restartAttemptsRef.current = 0;
      setNoticeText(null);
      // Do NOT open a second simultaneous getUserMedia({ audio }) stream while
      // SpeechRecognition is active — mobile, Safari, and Bluetooth mics drop STT when contended.
    };

    rec.onresult = (event: SpeechRecognitionEventLike) => {
      if (isProcessingRef.current || isSpeakingRef.current) return;
      audioEngine.pulseListeningActivity(1050);

      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = (result[0]?.transcript ?? '').trim();
        if (!transcript) continue;

        if (result.isFinal) {
          clearSilenceSubmitTimer();
          interimWakeFlashedRef.current = false;
          latestInterimRef.current = '';
          setInterimText('');

          const curSettings = settingsRef.current;
          const isAwake = stateRef.current === 'awake';

          if (curSettings.listeningMode === 'direct') {
            const stripped = detectWakeWord(transcript, curSettings.customWakeWords);
            const finalCmd =
              stripped.matched && stripped.command.length > 0 ? stripped.command : transcript;
            void sendCommand(finalCmd, 'direct');
            return;
          }

          if (isAwake) {
            const wakeCheck = detectWakeWord(transcript, curSettings.customWakeWords);
            if (wakeCheck.matched && !wakeCheck.command) {
              enterAwakeWindow(AWAKE_TIMEOUT_MS, {
                playChime: true,
                promptText: 'Yes, listening for your command…',
              });
              return;
            }
            const cmd = wakeCheck.matched && wakeCheck.command ? wakeCheck.command : transcript;
            void sendCommand(cmd, isFollowUpAwakeRef.current ? 'followup' : 'wake');
            return;
          }

          const match = detectWakeWord(transcript, curSettings.customWakeWords);
          if (match.matched) {
            if (match.command.length > 1) {
              triggerPulse();
              audioEngine.playWakeChime(curSettings.soundChimes);
              void sendCommand(match.command, 'wake');
              return;
            }
            enterAwakeWindow(AWAKE_TIMEOUT_MS, {
              playChime: true,
              promptText: 'At your service. Speak your command…',
            });
            return;
          }
        } else {
          interimChunk += (interimChunk ? ' ' : '') + transcript;
        }
      }

      if (interimChunk) {
        const curSettings = settingsRef.current;
        if (stateRef.current === 'awake' || curSettings.listeningMode === 'direct') {
          latestInterimRef.current = interimChunk;
          setInterimText(interimChunk);
          if (stateRef.current === 'awake' && awakeDeadlineRef.current > 0) {
            awakeDeadlineRef.current = Math.max(
              awakeDeadlineRef.current,
              performance.now() + 5000
            );
          }
          // Auto-submit after 1.55s of silence so delayed/missing browser isFinal never leaves user hanging
          clearSilenceSubmitTimer();
          const snapshot = interimChunk;
          silenceSubmitTimerRef.current = window.setTimeout(() => {
            if (isProcessingRef.current || isSpeakingRef.current) return;
            const wakeCheck = detectWakeWord(snapshot, settingsRef.current.customWakeWords);
            if (wakeCheck.matched && !wakeCheck.command) return;
            const cmd = wakeCheck.matched && wakeCheck.command ? wakeCheck.command : snapshot;
            if (cmd.trim().length >= 2) {
              latestInterimRef.current = '';
              void sendCommand(
                cmd,
                settingsRef.current.listeningMode === 'direct'
                  ? 'direct'
                  : isFollowUpAwakeRef.current
                  ? 'followup'
                  : 'wake'
              );
            }
          }, INTERIM_SILENCE_SUBMIT_MS);
        } else {
          const interimMatch = detectWakeWord(interimChunk, curSettings.customWakeWords);
          if (interimMatch.matched) {
            if (!interimWakeFlashedRef.current) {
              interimWakeFlashedRef.current = true;
              triggerPulse();
            }
            setInterimText(
              interimMatch.command
                ? `Heard “${interimMatch.wakePhrase}” — ${interimMatch.command}`
                : `Heard “${interimMatch.wakePhrase}”…`
            );
            clearSilenceSubmitTimer();
            const capturedCmd = interimMatch.command;
            silenceSubmitTimerRef.current = window.setTimeout(() => {
              if (isProcessingRef.current || isSpeakingRef.current) return;
              if (capturedCmd.trim().length >= 2) {
                audioEngine.playWakeChime(settingsRef.current.soundChimes);
                void sendCommand(capturedCmd, 'wake');
              } else {
                enterAwakeWindow(AWAKE_TIMEOUT_MS, {
                  playChime: true,
                  promptText: 'At your service. Speak your command…',
                });
              }
            }, INTERIM_SILENCE_SUBMIT_MS);
          } else {
            setInterimText(interimChunk);
          }
        }
      }
    };

    rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
      const code = event.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        shouldListenRef.current = false;
        setIsMicEnabled(false);
        clearAwakeTimer();
        audioEngine.stopMicMonitor();
        setAssistantState('idle');
        stateRef.current = 'idle';
        setErrorBanner(
          'Microphone permission was denied. Allow mic access in your browser bar and try again.'
        );
        return;
      }
      if (code === 'audio-capture') {
        shouldListenRef.current = false;
        setIsMicEnabled(false);
        setAssistantState('idle');
        stateRef.current = 'idle';
        setErrorBanner('No microphone input device was detected.');
        return;
      }
      if (code === 'network') {
        setNoticeText('Voice recognition hit a network hiccup — reconnecting (or type below).');
      } else if (code === 'aborted' && restartAttemptsRef.current >= 2) {
        setNoticeText('Microphone session paused by browser — tap the mic again or type below.');
      }
    };

    rec.onend = () => {
      if (recognitionRef.current !== rec) return;
      recognitionRef.current = null;
      if (!shouldListenRef.current || isProcessingRef.current || isSpeakingRef.current) {
        return;
      }

      // If browser stopped recognition right after speech without firing isFinal, submit captured words!
      const pending = latestInterimRef.current.trim();
      if (
        pending.length >= 2 &&
        (stateRef.current === 'awake' || settingsRef.current.listeningMode === 'direct')
      ) {
        clearSilenceSubmitTimer();
        latestInterimRef.current = '';
        setInterimText('');
        const wakeCheck = detectWakeWord(pending, settingsRef.current.customWakeWords);
        const cmd = wakeCheck.matched && wakeCheck.command ? wakeCheck.command : pending;
        if (!wakeCheck.matched || wakeCheck.command.length >= 2) {
          void sendCommand(
            cmd,
            settingsRef.current.listeningMode === 'direct'
              ? 'direct'
              : isFollowUpAwakeRef.current
              ? 'followup'
              : 'wake'
          );
          return;
        }
      }

      const attempt = restartAttemptsRef.current++;
      const delay = Math.min(2000, 220 * Math.pow(1.45, Math.min(attempt, 5)));
      restartTimerRef.current = window.setTimeout(() => {
        if (shouldListenRef.current && !isProcessingRef.current && !isSpeakingRef.current) {
          startRecognitionRef.current();
        }
      }, delay);
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      restartTimerRef.current = window.setTimeout(() => {
        if (shouldListenRef.current && !isProcessingRef.current && !isSpeakingRef.current) {
          startRecognitionRef.current();
        }
      }, 450);
    }
  }, [
    clearAwakeTimer,
    clearSilenceSubmitTimer,
    enterAwakeWindow,
    sendCommand,
    stopRecognitionInstance,
    triggerPulse,
  ]);

  useEffect(() => {
    startRecognitionRef.current = startRecognition;
  }, [startRecognition]);

  const startListening = useCallback(
    async (options?: { immediateWake?: boolean }) => {
      setErrorBanner(null);
      setNoticeText(null);
      audioEngine.ensureContext();

      if (!getSpeechRecognitionCtor()) {
        setErrorBanner(
          'Voice recognition requires Chrome, Edge, or Safari. You can still type commands below.'
        );
        return;
      }

      shouldListenRef.current = true;
      setIsMicEnabled(true);
      setInterimText('');

      if (options?.immediateWake) {
        enterAwakeWindow(AWAKE_TIMEOUT_MS, {
          playChime: true,
          promptText: 'Listening… speak your command now.',
        });
      } else {
        setAssistantState('listening');
        stateRef.current = 'listening';
        setCaption('Say “Jarvis” or “Hey Jarvis”.');
        audioEngine.playPowerUp(settingsRef.current.soundChimes);
        triggerPulse();
      }

      startRecognition();
    },
    [enterAwakeWindow, startRecognition, triggerPulse]
  );

  const stopListening = useCallback(() => {
    shouldListenRef.current = false;
    isSpeakingRef.current = false;
    setIsMicEnabled(false);
    setActiveSpeakingId(null);
    setIsTestingVoice(false);
    clearAwakeTimer();
    stopRecognitionInstance();
    audioEngine.stopSpeech();
    audioEngine.stopMicMonitor();
    audioEngine.playStandby(settingsRef.current.soundChimes);
    setInterimText('');
    setAssistantState('idle');
    stateRef.current = 'idle';
    setCaption('How can I help you today?');
  }, [clearAwakeTimer, stopRecognitionInstance]);

  // Left dock button: continuous "Jarvis" / "Hey Jarvis" wake-word toggle
  const handleToggleWakeCommand = useCallback(() => {
    audioEngine.ensureContext();
    if (isMicEnabled) {
      stopListening();
    } else {
      void startListening({ immediateWake: false });
    }
  }, [isMicEnabled, startListening, stopListening]);

  const handleInterruptSpeech = useCallback(() => {
    isSpeakingRef.current = false;
    audioEngine.stopSpeech();
    setActiveSpeakingId(null);
    setIsTestingVoice(false);
    if (shouldListenRef.current) {
      setAssistantState('listening');
      stateRef.current = 'listening';
      setCaption('Say “Jarvis” or tap the mic.');
      window.setTimeout(() => {
        if (shouldListenRef.current && !isProcessingRef.current && !isSpeakingRef.current) {
          startRecognition();
        }
      }, 150);
    } else {
      setAssistantState('idle');
      stateRef.current = 'idle';
      setCaption('How can I help you today?');
    }
  }, [startRecognition]);

  const hasRinging = useMemo(
    () => timers.some((t) => t.status === 'ringing') || alarms.some((a) => a.ringing),
    [timers, alarms]
  );

  const primaryTimer = useMemo(() => {
    const ringing = timers.find((t) => t.status === 'ringing');
    if (ringing) return ringing;
    const running = timers
      .filter((t) => t.status === 'running')
      .sort((a, b) => a.remainingMs - b.remainingMs);
    if (running.length > 0) return running[0];
    return timers.find((t) => t.status === 'paused') ?? null;
  }, [timers]);

  const timerRingProgress = useMemo(() => {
    if (!primaryTimer) return null;
    if (primaryTimer.status === 'ringing') return 1;
    if (primaryTimer.totalMs <= 0) return null;
    return Math.max(0, Math.min(1, primaryTimer.remainingMs / primaryTimer.totalMs));
  }, [primaryTimer]);

  // Center "Tap to Talk" & Arc Reactor click: IMMEDIATELY wakes & listens for a direct command!
  const handleTapToTalk = useCallback(() => {
    audioEngine.ensureContext();
    if (hasRinging) {
      dismissRinging();
      return;
    }
    if (assistantState === 'speaking') {
      handleInterruptSpeech();
      return;
    }
    if (assistantState === 'thinking') {
      return;
    }
    if (!isMicEnabled) {
      void startListening({ immediateWake: true });
      return;
    }
    if (assistantState === 'awake') {
      const pending = latestInterimRef.current.trim();
      if (pending.length >= 2) {
        clearAwakeTimer();
        clearSilenceSubmitTimer();
        latestInterimRef.current = '';
        setInterimText('');
        const wakeCheck = detectWakeWord(pending, settingsRef.current.customWakeWords);
        const cmd = wakeCheck.matched && wakeCheck.command ? wakeCheck.command : pending;
        if (cmd.trim().length >= 2) {
          void sendCommand(cmd, 'direct');
          return;
        }
      }
      clearAwakeTimer();
      clearSilenceSubmitTimer();
      latestInterimRef.current = '';
      setInterimText('');
      setAssistantState('listening');
      stateRef.current = 'listening';
      setCaption('Standby — say “Jarvis” or tap to talk.');
      return;
    }
    enterAwakeWindow(AWAKE_TIMEOUT_MS, {
      playChime: true,
      promptText: 'Listening… speak your command now.',
    });
  }, [
    assistantState,
    clearAwakeTimer,
    clearSilenceSubmitTimer,
    dismissRinging,
    enterAwakeWindow,
    handleInterruptSpeech,
    hasRinging,
    isMicEnabled,
    sendCommand,
    startListening,
  ]);

  const handleUpdateSetting = useCallback(
    <K extends keyof JarvisSettings>(key: K, value: JarvisSettings[K]) => {
      audioEngine.ensureContext();
      setSettings((prev) => ({ ...prev, [key]: value }));
      if (
        key === 'recognitionLang' &&
        shouldListenRef.current &&
        !isSpeakingRef.current &&
        !isProcessingRef.current
      ) {
        window.setTimeout(() => startRecognitionRef.current(), 80);
      }
      if (key === 'muteOutput' && value === true && isSpeakingRef.current) {
        handleInterruptSpeech();
      }
      if (key === 'reactorTheme') {
        triggerPulse();
      }
    },
    [handleInterruptSpeech, triggerPulse]
  );

  const handleRunProtocol = useCallback(
    (protocol: 'briefing' | 'focus' | 'overdrive') => {
      audioEngine.ensureContext();
      if (protocol === 'briefing') {
        setActiveTab('transcript');
        void sendCommand(
          'Give me a brief J.A.R.V.I.S. status report: current time, pending tasks, active timers, alarms, and device battery.',
          'text'
        );
      } else if (protocol === 'focus') {
        createTimer(25 * 60, 'Focus session');
        setSettings((prev) => ({ ...prev, ambientHum: true }));
        audioEngine.playWakeChime(settingsRef.current.soundChimes);
        const honorific =
          settingsRef.current.formOfAddress === 'maam'
            ? ", ma'am"
            : settingsRef.current.formOfAddress === 'none'
            ? ''
            : ', sir';
        const line = `Focus session initiated${honorific}. Twenty-five minutes on the clock with ambient reactor hum engaged.`;
        const id = makeId();
        setMessages((prev) => [
          ...prev,
          {
            id,
            role: 'model',
            text: line,
            timestamp: formatNowTime(),
            actions: ['Timer: Focus session (25m)', 'Hum: on'],
          },
        ]);
        void speakResponse(line, id, { allowFollowUp: false });
      } else if (protocol === 'overdrive') {
        const nextTheme = settingsRef.current.reactorTheme === 'overdrive' ? 'crimson' : 'overdrive';
        setSettings((prev) => ({ ...prev, reactorTheme: nextTheme }));
        audioEngine.playPowerUp(settingsRef.current.soundChimes);
        triggerPulse();
        const honorific =
          settingsRef.current.formOfAddress === 'maam'
            ? ", ma'am"
            : settingsRef.current.formOfAddress === 'none'
            ? ''
            : ', sir';
        const line =
          nextTheme === 'overdrive'
            ? `House Party protocol engaged${honorific}. Core output set to overdrive. Try not to scratch the ceiling.`
            : `Standing down from overdrive${honorific}. Returning arc core to signature crimson.`;
        const id = makeId();
        setMessages((prev) => [
          ...prev,
          {
            id,
            role: 'model',
            text: line,
            timestamp: formatNowTime(),
            actions: [`Theme: ${nextTheme}`],
          },
        ]);
        void speakResponse(line, id, { allowFollowUp: false });
      }
    },
    [createTimer, sendCommand, speakResponse, triggerPulse]
  );

  const handleReplay = useCallback(
    (msg: TranscriptMessage) => {
      if (activeSpeakingId === msg.id) {
        handleInterruptSpeech();
        return;
      }
      audioEngine.ensureContext();
      const cached = blobCacheRef.current.get(msg.id);
      void speakResponse(msg.text, msg.id, {
        allowFollowUp: false,
        cachedBlob: cached,
      });
    },
    [activeSpeakingId, handleInterruptSpeech, speakResponse]
  );

  const handleTestVoice = useCallback(() => {
    if (isTestingVoice) {
      handleInterruptSpeech();
      return;
    }
    audioEngine.ensureContext();
    setIsTestingVoice(true);
    const honorific =
      settingsRef.current.formOfAddress === 'maam'
        ? ", ma'am"
        : settingsRef.current.formOfAddress === 'none'
        ? ''
        : ', sir';
    const sample = `Good evening${honorific}. Arc reactor output is steady, holographic controls are calibrated, and I am entirely at your service.`;
    void speakResponse(sample, null, { allowFollowUp: false });
  }, [handleInterruptSpeech, isTestingVoice, speakResponse]);

  const handleSubmitText = (e: React.FormEvent) => {
    e.preventDefault();
    const val = inputText.trim();
    if (!val || isProcessingRef.current) return;
    audioEngine.ensureContext();
    setInputText('');
    void sendCommand(val, 'text');
  };

  const handleAnalyzeVision = (payload: {
    mimeType: string;
    data: string;
    previewUrl: string;
    prompt: string;
  }) => {
    audioEngine.ensureContext();
    setActiveTab('transcript');
    void sendCommand(payload.prompt, 'vision', {
      mimeType: payload.mimeType,
      data: payload.data,
      previewUrl: payload.previewUrl,
    });
  };

  const handleExportHtml = () => {
    downloadStandaloneHtml(settings);
    setExportedFeedback(true);
    window.setTimeout(() => setExportedFeedback(false), 2000);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (e.key === 'Escape') {
        if (cameraModalOpen) {
          setCameraModalOpen(false);
        } else if (hasRinging) {
          dismissRinging();
        } else if (isSpeakingRef.current) {
          handleInterruptSpeech();
        } else if (stateRef.current === 'awake') {
          clearAwakeTimer();
          setAssistantState('listening');
          stateRef.current = 'listening';
          setCaption('Say “Jarvis” or tap the mic.');
        }
      } else if (e.key === '/' && !typing && !cameraModalOpen) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cameraModalOpen, clearAwakeTimer, dismissRinging, handleInterruptSpeech, hasRinging]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      shouldListenRef.current = false;
      clearAwakeTimer();
      stopRecognitionInstance();
      audioEngine.stopAlarmLoop();
      audioEngine.setAmbientHum(false);
      audioEngine.stopSpeech();
      audioEngine.stopMicMonitor();
      for (const msg of messagesRef.current) {
        if (msg.audioUrl) URL.revokeObjectURL(msg.audioUrl);
      }
    };
  }, [clearAwakeTimer, stopRecognitionInstance]);

  const railColor = RAIL_COLOR[settings.reactorTheme];
  const clockTime = nowDate.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
  const clockDate = nowDate.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const liveStatus = (() => {
    if (hasRinging) return { label: 'Alert', dot: 'bg-red-400 animate-ping', text: 'text-red-300' };
    switch (assistantState) {
      case 'awake':
        return {
          label: `Listening · ${Math.ceil(followUpSeconds)}s`,
          dot: 'bg-[#ff3b4a] animate-pulse',
          text: 'text-red-200',
        };
      case 'listening':
        return {
          label: 'Wake Armed',
          dot: 'bg-[#ff3b4a]',
          text: 'text-red-200',
        };
      case 'thinking':
        return {
          label: thinkingSecs > 0 ? `Thinking · ${thinkingSecs}s` : 'Thinking…',
          dot: 'bg-amber-400 animate-pulse',
          text: 'text-amber-200',
        };
      case 'speaking':
        return {
          label: 'Speaking',
          dot: 'bg-[#ff3b4a] animate-pulse',
          text: 'text-white',
        };
      case 'error':
        return { label: 'Check Alert', dot: 'bg-red-500', text: 'text-red-300' };
      default:
        return {
          label: diagnostics.online ? 'Online' : 'Offline',
          dot: diagnostics.online ? 'bg-emerald-400' : 'bg-red-500',
          text: diagnostics.online ? 'text-emerald-300' : 'text-red-300',
        };
    }
  })();

  const quoteDisplay = interimText || caption;
  const tapLabel = hasRinging
    ? 'Dismiss Alert'
    : assistantState === 'speaking'
    ? 'Tap to Stop'
    : assistantState === 'thinking'
    ? 'Processing…'
    : assistantState === 'awake'
    ? 'Speak Now'
    : 'Tap to Talk';

  return (
    <div className="min-h-dvh lg:h-dvh flex flex-col bg-[#030103] text-[#f6f1f2] lg:overflow-hidden relative selection:bg-red-600/40">
      {/* Ambient top/bottom subtle crimson atmospheric wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_68%_38%_at_50%_0%,rgba(255,24,40,0.12),transparent_70%),radial-gradient(ellipse_62%_32%_at_50%_100%,rgba(255,20,38,0.10),transparent_70%)]"
      />

      {/* TOP HUD HEADER BAR */}
      <header className="relative z-20 shrink-0 px-3 sm:px-5 lg:px-6 pt-2.5 pb-3">
        <div className="flex items-center justify-between gap-4">
          {/* Left brand emblem & lockup (J.A.R.V.I.S.) */}
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <svg
              aria-hidden="true"
              viewBox="0 0 40 40"
              className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 drop-shadow-[0_0_8px_rgba(255,34,48,0.45)]"
            >
              <circle cx="20" cy="20" r="16" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeDasharray="76 24" />
              <circle cx="20" cy="20" r="9.5" fill="none" stroke={railColor} strokeWidth="2.2" />
              <circle cx="20" cy="20" r="3" fill="#ffffff" />
            </svg>
            <div className="leading-none">
              <div className="font-display text-base sm:text-lg font-bold tracking-[0.16em] text-white whitespace-nowrap">
                J.A.R.V.I.S.
              </div>
              <div className="hidden sm:block text-[9.5px] font-mono tracking-[0.22em] text-[#a89ca0] uppercase mt-0.5 whitespace-nowrap">
                STARK VOICE INTERFACE
              </div>
            </div>
          </div>

          {/* Center glowing outlined JARVIS + AI ASSISTANT */}
          <div className="hidden md:flex flex-col items-center justify-center text-center leading-none select-none shrink-0">
            <span className="font-display text-2xl xl:text-[30px] font-bold tracking-[0.24em] hud-title-outline pl-[0.24em]">
              JARVIS
            </span>
            <span className="text-[10px] font-mono tracking-[0.34em] text-[#dfd5d8] mt-1 pl-[0.34em]">
              AI ASSISTANT
            </span>
          </div>

          {/* Right live clock & real hardware status indicators */}
          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <div className="text-right leading-tight">
              <div className="font-display text-xs sm:text-sm font-semibold text-white tabular-nums whitespace-nowrap">
                {clockTime}
              </div>
              <div className="text-[10px] text-[#9b8d91] tabular-nums whitespace-nowrap">
                {clockDate}
              </div>
            </div>
            <span aria-hidden="true" className="hidden sm:block h-7 w-px bg-red-500/45" />
            <div className="hidden sm:flex items-center gap-2.5 text-white/90">
              {diagnostics.online ? (
                <Wifi className="w-4 h-4 text-white" aria-label="Network online" />
              ) : (
                <WifiOff className="w-4 h-4 text-red-400" aria-label="Network offline" />
              )}
              <button
                type="button"
                onClick={() => {
                  audioEngine.ensureContext();
                  setErrorBanner(null);
                  setHandTrackingEnabled((v) => !v);
                }}
                title={handTrackingEnabled ? 'Hand tracking active' : 'Enable hand tracking'}
                aria-label="Toggle hand tracking"
                className={`cursor-pointer transition-colors ${
                  handTrackingEnabled ? 'text-[#ff3b4a]' : 'text-white/75 hover:text-white'
                }`}
              >
                <Hand className="w-4 h-4" />
              </button>
              <div className="inline-flex items-center gap-1 text-xs font-mono tabular-nums whitespace-nowrap">
                {diagnostics.batteryCharging ? (
                  <BatteryCharging className="w-4 h-4 text-red-300" />
                ) : (
                  <Battery className="w-4 h-4 text-white" />
                )}
                <span>
                  {typeof diagnostics.batteryPercent === 'number'
                    ? `${diagnostics.batteryPercent}%`
                    : 'AC'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Angled neon crimson header conduit frame line */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 20"
          preserveAspectRatio="none"
          className="pointer-events-none absolute left-0 right-0 bottom-0 w-full h-5"
          style={{ filter: `drop-shadow(0 0 6px ${railColor}aa)` }}
        >
          <polyline
            points="0,16 320,16 362,3 560,3 576,10 864,10 880,3 1078,3 1120,16 1440,16"
            fill="none"
            stroke={railColor}
            strokeWidth="1.5"
            strokeOpacity="0.78"
            vectorEffect="non-scaling-stroke"
          />
          <line x1="600" y1="10" x2="840" y2="10" stroke="#ffd8d4" strokeWidth="2" strokeOpacity="0.55" vectorEffect="non-scaling-stroke" />
          <line x1="18" y1="16" x2="110" y2="16" stroke={railColor} strokeWidth="2.8" vectorEffect="non-scaling-stroke" />
          <line x1="1330" y1="16" x2="1422" y2="16" stroke={railColor} strokeWidth="2.8" vectorEffect="non-scaling-stroke" />
        </svg>
      </header>

      {/* MAIN 3-COLUMN COCKPIT HUD STAGE */}
      <div className="relative z-10 flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[276px_minmax(0,1fr)_292px] xl:grid-cols-[306px_minmax(0,1fr)_322px] gap-3 xl:gap-4 px-3 sm:px-5 lg:px-5 py-2.5 lg:overflow-hidden">
        {/* LEFT WING: Timers/Clock + System Status */}
        <aside className="order-2 lg:order-1 flex flex-col gap-3 min-h-0">
          <ChronoHudPanel
            theme={settings.reactorTheme}
            timers={timers}
            alarms={alarms}
            stopwatchMs={stopwatchDisplayMs}
            stopwatchRunning={stopwatchStartedAt !== null}
            stopwatchLaps={stopwatchLaps}
            onCreateTimer={createTimer}
            onToggleTimer={toggleTimer}
            onResetTimer={resetTimer}
            onDeleteTimer={deleteTimer}
            onDismissRinging={dismissRinging}
            onCreateAlarm={createAlarm}
            onToggleAlarm={toggleAlarm}
            onDeleteAlarm={deleteAlarm}
            onStopwatchAction={handleStopwatchAction}
            className="flex-1 min-h-[250px] lg:min-h-0"
          />

          <HudPanel
            title="System Status"
            icon={<Activity className="w-4 h-4" />}
            theme={settings.reactorTheme}
            className="shrink-0"
          >
            <SystemStatusGauges
              diagnostics={diagnostics}
              audioLevel={audioLevel}
              isMicActive={isMicEnabled}
            />
          </HudPanel>
        </aside>

        {/* CENTER HOLOGRAPHIC STAGE */}
        <main
          className={`order-1 lg:order-2 relative flex flex-col items-center justify-between min-h-[540px] lg:min-h-0 px-2 sm:px-4 py-1 overflow-hidden ${
            STAGE_BG_BY_THEME[settings.reactorTheme]
          }`}
        >
          {/* Subtle crimson circuit grid backdrop */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 hud-circuit-grid" />

          {/* Upper-left live state + Upper-right italicized live quote (matches reference screenshot!) */}
          <div className="relative z-10 w-full flex items-start justify-between gap-4 px-1 pt-1 shrink-0">
            <div className="leading-tight shrink-0">
              <div className="font-display text-sm sm:text-base font-bold tracking-wider text-white">
                JARVIS
              </div>
              <div
                aria-live="polite"
                className={`mt-1 inline-flex items-center gap-1.5 text-xs font-medium tabular-nums ${liveStatus.text}`}
              >
                <span className={`w-2 h-2 rounded-full ${liveStatus.dot}`} />
                <span>{liveStatus.label}</span>
              </div>
              <div className="mt-0.5 text-[10px] font-mono text-[#9b8d91]">
                {settings.voiceEngine === 'fish'
                  ? `Fish Audio · ${
                      settings.fishVoiceLabel ||
                      (settings.fishVoiceId ? settings.fishVoiceId.slice(0, 8) : settings.fishModel)
                    }`
                  : settings.voiceEngine === 'studio'
                  ? `OG ${settings.studioVoice} · ${
                      settings.voiceDsp === 'hud' && settings.vocalResonance
                        ? 'Mark HUD'
                        : settings.voiceDsp === 'deep' && settings.vocalResonance
                        ? 'Deep Core'
                        : 'Clean'
                    }`
                  : 'Local OS Voice'}
              </div>
            </div>

            <blockquote className="max-w-[64%] sm:max-w-[320px] text-right italic text-xs sm:text-[13.5px] leading-snug text-[#f4ecee] line-clamp-3">
              “{quoteDisplay}”
            </blockquote>
          </div>

          {/* Alerts / notices */}
          {(errorBanner || noticeText) && (
            <div className="relative z-20 w-full max-w-md mt-1 shrink-0">
              {errorBanner ? (
                <div
                  role="alert"
                  className="flex items-start justify-between gap-2 px-3 py-1.5 rounded bg-red-950/85 border border-red-500/60 text-[11.5px] text-red-100"
                >
                  <span className="leading-snug">{errorBanner}</span>
                  <button
                    type="button"
                    onClick={() => setErrorBanner(null)}
                    aria-label="Dismiss error"
                    className="text-red-300 hover:text-white shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <p className="text-center text-[11px] text-[#b9abb0]">{noticeText}</p>
              )}
            </div>
          )}

          {/* FLOATING ARC REACTOR + HOLOGRAPHIC PROJECTION PEDESTAL */}
          <div className="relative z-10 flex-1 min-h-0 w-full flex flex-col items-center justify-center py-1">
            <div className="relative z-10 flex items-center justify-center">
              <ArcReactor
                state={assistantState}
                theme={settings.reactorTheme}
                coreStyle={settings.reactorStyle}
                glowIntensity={settings.reactorGlow}
                spinMultiplier={settings.reactorSpeed}
                coilCount={settings.reactorCoils}
                pulseToken={pulseToken}
                spinBoostToken={spinBoostToken}
                followUpProgress={followUpProgress}
                timerProgress={timerRingProgress}
                isRinging={hasRinging}
                handPoseRef={handPoseRef}
                conclusionNodes={
                  analysis
                    ? analysis.conclusions.map((c) => ({
                        index: c.index,
                        probability: c.probability,
                        category: c.category,
                      }))
                    : []
                }
                activeConclusionIndex={activeConclusionIndex}
                sizeClassName="w-[min(62vw,290px)] h-[min(62vw,290px)] sm:w-[300px] sm:h-[300px] lg:w-[min(35vh,315px)] lg:h-[min(35vh,315px)] xl:w-[min(41vh,370px)] xl:h-[min(41vh,370px)]"
                onClick={handleTapToTalk}
                onLevelSample={setAudioLevel}
              />
              {/* Active timer floating readout below core center when running */}
              {primaryTimer && (
                <div className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded bg-black/80 border border-red-500/50 text-[11px] font-mono tabular-nums text-white shadow-[0_0_12px_rgba(255,30,46,0.45)] whitespace-nowrap">
                  {primaryTimer.label}:{' '}
                  <span className="text-red-300 font-semibold">
                    {primaryTimer.status === 'ringing'
                      ? 'DONE'
                      : formatTimerMs(primaryTimer.remainingMs)}
                  </span>
                </div>
              )}
            </div>

            {/* Interactive probability node strip when All Conclusions Matrix is loaded */}
            {analysis && analysis.conclusions.length > 0 && (
              <div className="relative z-20 -mt-1 mb-0.5 flex flex-wrap items-center justify-center gap-1 max-w-full px-2">
                {analysis.conclusions.map((item) => {
                  const selected = activeConclusionIndex === item.index;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveConclusionIndex(item.index);
                        setActiveTab('matrix');
                        triggerPulse();
                      }}
                      title={`${item.title} — ${item.probability}%`}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        selected
                          ? 'bg-red-600/80 border-rose-200 text-white shadow-[0_0_10px_rgba(255,34,48,0.65)]'
                          : 'bg-black/75 border-red-500/35 text-[#dcd0d4] hover:border-red-400 hover:text-white'
                      }`}
                    >
                      #{item.index} {item.probability}%
                    </button>
                  );
                })}
              </div>
            )}

            <HoloPedestal
              theme={settings.reactorTheme}
              state={assistantState}
              audioLevel={audioLevel}
            />
          </div>

          {/* ICONIC 3-PART HOLOGRAPHIC BOTTOM DOCK (Voice Command | Tap to Talk | Hand Control) */}
          <div className="relative z-20 w-full max-w-[540px] flex flex-col items-center gap-2 shrink-0 pb-1">
            <div className="w-full flex items-center justify-center gap-1.5 sm:gap-2.5">
              {/* Left glowing chevron */}
              <svg
                aria-hidden="true"
                viewBox="0 0 28 52"
                className="hidden sm:block w-5 h-10 shrink-0 opacity-80"
                style={{ filter: `drop-shadow(0 0 5px ${railColor})` }}
              >
                <polyline points="20,4 6,26 20,48" fill="none" stroke={railColor} strokeWidth="2.2" />
                <polyline points="26,12 16,26 26,40" fill="none" stroke={railColor} strokeWidth="1.4" strokeOpacity="0.6" />
              </svg>

              {/* Left Wing: Voice Command (continuous wake-word listener) */}
              <button
                type="button"
                onClick={handleToggleWakeCommand}
                aria-pressed={isMicEnabled}
                className={`hud-wing-left flex-1 max-w-[178px] h-[58px] sm:h-[62px] px-3 sm:px-4 flex items-center justify-center gap-2.5 border transition-all cursor-pointer select-none ${
                  isMicEnabled
                    ? 'bg-gradient-to-b from-red-700/60 to-red-950/90 border-red-400 text-white shadow-[0_0_20px_rgba(255,30,46,0.5)]'
                    : 'bg-[#0c0205]/92 hover:bg-red-950/55 border-red-500/65 text-[#f4ecee] shadow-[inset_0_0_16px_rgba(255,24,40,0.18)]'
                }`}
              >
                <AudioLines className="w-5 h-5 text-[#ff3b4a] shrink-0" />
                <span className="text-left leading-tight font-display text-[11.5px] sm:text-xs font-semibold tracking-wide whitespace-nowrap">
                  Voice
                  <br />
                  {isMicEnabled ? 'Armed' : 'Command'}
                </span>
              </button>

              {/* Center Large Glowing Circular Mic Button (Tap to Talk) */}
              <div className="relative flex flex-col items-center shrink-0 mx-0.5 sm:mx-1">
                <button
                  type="button"
                  onClick={handleTapToTalk}
                  aria-label={tapLabel}
                  className="group relative w-[74px] h-[74px] sm:w-[82px] sm:h-[82px] rounded-full flex items-center justify-center cursor-pointer select-none active:scale-95 transition-transform"
                >
                  {/* Orbiting luminous ring */}
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 100 100"
                    className={`absolute inset-0 w-full h-full ${
                      assistantState === 'awake' ||
                      assistantState === 'thinking' ||
                      assistantState === 'speaking'
                        ? 'hud-orbit-fast'
                        : 'hud-orbit-slow'
                    }`}
                    style={{ filter: `drop-shadow(0 0 9px ${railColor})` }}
                  >
                    <circle
                      cx="50"
                      cy="50"
                      r="46"
                      fill="none"
                      stroke={railColor}
                      strokeWidth="2.4"
                      strokeOpacity="0.45"
                    />
                    <path
                      d="M 50 4 A 46 46 0 0 1 94 62"
                      fill="none"
                      stroke="#ffd8d4"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                    <path
                      d="M 50 96 A 46 46 0 0 1 8 34"
                      fill="none"
                      stroke={railColor}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                  </svg>

                  {/* Inner dark glowing button core */}
                  <span
                    className={`w-[58px] h-[58px] sm:w-[64px] sm:h-[64px] rounded-full flex items-center justify-center border transition-all ${
                      hasRinging || assistantState === 'awake'
                        ? 'bg-red-600/85 border-rose-200 shadow-[0_0_24px_rgba(255,40,56,0.9)]'
                        : assistantState === 'speaking'
                        ? 'bg-red-700/75 border-red-300 shadow-[0_0_22px_rgba(255,34,48,0.75)]'
                        : 'bg-[#120206] group-hover:bg-red-950/85 border-red-500/80 shadow-[inset_0_0_18px_rgba(255,24,40,0.45)]'
                    }`}
                  >
                    {hasRinging ? (
                      <BellOff className="w-6 h-6 text-white" />
                    ) : assistantState === 'thinking' ? (
                      <Loader2 className="w-6 h-6 text-white animate-spin" />
                    ) : assistantState === 'speaking' ? (
                      <Square className="w-5 h-5 text-white fill-white" />
                    ) : (
                      <Mic className="w-6 h-6 sm:w-7 sm:h-7 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.6)]" />
                    )}
                  </span>
                </button>
                <span className="mt-1 font-display text-[10.5px] font-semibold tracking-wider text-[#f4ecee] whitespace-nowrap">
                  {tapLabel}
                </span>
              </div>

              {/* Right Wing: Hand Control (3D webcam gesture tracking) */}
              <button
                type="button"
                onClick={() => {
                  audioEngine.ensureContext();
                  setErrorBanner(null);
                  setHandTrackingEnabled((v) => !v);
                }}
                aria-pressed={handTrackingEnabled}
                className={`hud-wing-right flex-1 max-w-[178px] h-[58px] sm:h-[62px] px-3 sm:px-4 flex items-center justify-center gap-2.5 border transition-all cursor-pointer select-none ${
                  handTrackingEnabled
                    ? 'bg-gradient-to-b from-red-700/60 to-red-950/90 border-red-400 text-white shadow-[0_0_20px_rgba(255,30,46,0.5)]'
                    : 'bg-[#0c0205]/92 hover:bg-red-950/55 border-red-500/65 text-[#f4ecee] shadow-[inset_0_0_16px_rgba(255,24,40,0.18)]'
                }`}
              >
                <Hand className="w-5 h-5 text-[#ff3b4a] shrink-0" />
                <span className="text-left leading-tight font-display text-[11.5px] sm:text-xs font-semibold tracking-wide whitespace-nowrap">
                  Hand
                  <br />
                  {handTrackingEnabled ? 'Active' : 'Control'}
                </span>
              </button>

              {/* Right glowing chevron */}
              <svg
                aria-hidden="true"
                viewBox="0 0 28 52"
                className="hidden sm:block w-5 h-10 shrink-0 opacity-80"
                style={{ filter: `drop-shadow(0 0 5px ${railColor})` }}
              >
                <polyline points="8,4 22,26 8,48" fill="none" stroke={railColor} strokeWidth="2.2" />
                <polyline points="2,12 12,26 2,40" fill="none" stroke={railColor} strokeWidth="1.4" strokeOpacity="0.6" />
              </svg>
            </div>

            {/* Sleek translucent command bar right under dock */}
            <form
              onSubmit={handleSubmitText}
              className="w-full flex items-center gap-1 p-1 pl-3.5 bg-[#0a0205]/92 border border-red-500/40 focus-within:border-red-400 rounded-lg shadow-[0_0_14px_rgba(255,24,40,0.14)] transition-colors"
            >
              <input
                ref={inputRef}
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  matrixMode
                    ? 'Matrix AI ON — ask anything for all possible conclusions…'
                    : 'Ask J.A.R.V.I.S. or press "/" to type…'
                }
                aria-label="Command input"
                disabled={assistantState === 'thinking'}
                className="flex-1 min-w-0 bg-transparent text-xs sm:text-[13px] text-white placeholder:text-[#7c6d71] focus:outline-none disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => {
                  setMatrixMode((v) => {
                    const next = !v;
                    if (next) setActiveTab('matrix');
                    return next;
                  });
                }}
                aria-pressed={matrixMode}
                aria-label="Toggle All Conclusions Matrix mode"
                title="All Conclusions Matrix AI"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-medium border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  matrixMode
                    ? 'bg-red-600/35 border-red-400 text-white shadow-[0_0_10px_rgba(255,34,48,0.4)]'
                    : 'border-transparent text-[#a89ca0] hover:text-white hover:bg-red-500/15'
                }`}
              >
                <BrainCircuit className="w-3.5 h-3.5 text-[#ff4c58] shrink-0" />
                <span className="hidden sm:inline">Matrix</span>
              </button>
              <button
                type="button"
                onClick={() => setCameraModalOpen(true)}
                aria-label="Open visual camera scanner"
                title="Visual scanner"
                className="p-1.5 rounded text-[#a89ca0] hover:text-white hover:bg-red-500/15 transition-colors cursor-pointer shrink-0"
              >
                <Camera className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleUpdateSetting('muteOutput', !settings.muteOutput)}
                aria-label={settings.muteOutput ? 'Unmute voice replies' : 'Mute voice replies'}
                title={settings.muteOutput ? 'Unmute voice' : 'Mute voice'}
                className={`p-1.5 rounded transition-colors cursor-pointer shrink-0 ${
                  settings.muteOutput
                    ? 'text-red-400 bg-red-500/20'
                    : 'text-[#a89ca0] hover:text-white hover:bg-red-500/15'
                }`}
              >
                {settings.muteOutput ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <button
                type="submit"
                disabled={!inputText.trim() || assistantState === 'thinking'}
                aria-label="Send command"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded text-[11.5px] font-semibold bg-red-600 hover:bg-red-500 disabled:bg-white/[0.08] disabled:text-[#6f6266] text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowUp className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          </div>
        </main>

        {/* RIGHT WING: Activity Feed / World / OG Voice Studio + My Tasks */}
        <aside className="order-3 flex flex-col gap-3 min-h-0">
          <FeedHudPanel
            activeTab={activeTab}
            onChangeTab={setActiveTab}
            messages={messages}
            activeSpeakingId={activeSpeakingId}
            onReplay={handleReplay}
            onClearTranscript={handleClearTranscript}
            onQuickPrompt={(prompt) => {
              audioEngine.ensureContext();
              void sendCommand(prompt, 'text');
            }}
            weather={weather}
            onFetchWeather={fetchWeatherDirect}
            calcHistory={calcHistory}
            onRunCalculation={runCalculationDirect}
            notes={notes}
            onAddNote={addNote}
            onDeleteNote={deleteNote}
            settings={settings}
            browserVoices={browserVoices}
            isTestingVoice={isTestingVoice}
            onUpdateSetting={handleUpdateSetting}
            onTestVoice={handleTestVoice}
            handTrackingEnabled={handTrackingEnabled}
            onToggleHandTracking={() => {
              audioEngine.ensureContext();
              setErrorBanner(null);
              setHandTrackingEnabled((v) => !v);
            }}
            onPulseOrb={() => {
              audioEngine.ensureContext();
              audioEngine.playWakeChime(settingsRef.current.soundChimes);
              triggerPulse();
            }}
            onSpinOrb={() => {
              audioEngine.ensureContext();
              audioEngine.playPowerUp(settingsRef.current.soundChimes);
              setSpinBoostToken((n) => n + 1);
            }}
            analysis={analysis}
            isAnalyzing={isAnalyzing}
            activeConclusionIndex={activeConclusionIndex}
            onSelectConclusion={(idx) => {
              setActiveConclusionIndex(idx);
              if (idx !== null) triggerPulse();
            }}
            onRunAnalysis={(q) => {
              audioEngine.ensureContext();
              void runConclusionAnalysis(q, 'text');
            }}
            onClearAnalysis={() => {
              setAnalysis(null);
              setActiveConclusionIndex(null);
            }}
            onSpeakText={(text) => {
              audioEngine.ensureContext();
              void speakResponse(text, makeId(), { allowFollowUp: false });
            }}
            fishConfigured={fishConfigured}
            className="flex-1 min-h-[280px] lg:min-h-0"
          />

          <TasksHudPanel
            theme={settings.reactorTheme}
            tasks={tasks}
            onAddTask={addTask}
            onToggleTask={toggleTask}
            onDeleteTask={deleteTask}
            onClearDone={clearDoneTasks}
            className="min-h-[185px] lg:h-[34%] lg:max-h-[238px] shrink-0"
          />
        </aside>
      </div>

      {/* BOTTOM ANGLED CRIMSON CONDUIT FOOTER */}
      <footer className="relative z-20 shrink-0 px-4 sm:px-6 pt-3 pb-2 flex flex-wrap items-center justify-between gap-3 text-[11px]">
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 20"
          preserveAspectRatio="none"
          className="pointer-events-none absolute left-0 right-0 top-0 w-full h-5"
          style={{ filter: `drop-shadow(0 0 6px ${railColor}aa)` }}
        >
          <polyline
            points="0,4 500,4 542,16 898,16 940,4 1440,4"
            fill="none"
            stroke={railColor}
            strokeWidth="1.6"
            strokeOpacity="0.82"
            vectorEffect="non-scaling-stroke"
          />
          <line x1="560" y1="16" x2="880" y2="16" stroke="#ffd8d4" strokeWidth="2.2" strokeOpacity="0.6" vectorEffect="non-scaling-stroke" />
        </svg>

        {/* Left slanted neon red stripes + label */}
        <div className="flex items-center gap-3">
          <div aria-hidden="true" className="flex items-center gap-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className="block w-1.5 h-3 -skew-x-[28deg]"
                style={{
                  backgroundColor: railColor,
                  opacity: 0.45 + i * 0.13,
                  boxShadow: `0 0 6px ${railColor}`,
                }}
              />
            ))}
          </div>
          <span className="font-display tracking-[0.14em] text-[#dfd5d8] whitespace-nowrap">
            J.A.R.V.I.S. AI
          </span>
        </div>

        {/* Right concise interactive protocol / utility actions */}
        <nav aria-label="Quick protocols" className="flex items-center gap-2.5 sm:gap-3 text-[#cfc4c8]">
          <button
            type="button"
            onClick={() => handleRunProtocol('briefing')}
            className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            Briefing
          </button>
          <span aria-hidden="true" className="text-[#ff3b4a]">•</span>
          <button
            type="button"
            onClick={() => handleRunProtocol('focus')}
            className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            Focus 25m
          </button>
          <span aria-hidden="true" className="text-[#ff3b4a]">•</span>
          <button
            type="button"
            onClick={() => handleRunProtocol('overdrive')}
            className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            {settings.reactorTheme === 'overdrive' ? 'Normal Core' : 'Overdrive'}
          </button>
          <span aria-hidden="true" className="text-[#ff3b4a]">•</span>
          <button
            type="button"
            onClick={handleTestVoice}
            className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            {isTestingVoice ? 'Stop Voice' : 'Test Voice'}
          </button>
          <span aria-hidden="true" className="hidden sm:inline text-[#ff3b4a]">•</span>
          <button
            type="button"
            onClick={handleExportHtml}
            className="hidden sm:inline hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            {exportedFeedback ? 'Saved HTML' : 'Export HTML'}
          </button>
        </nav>
      </footer>

      <HandTrackerHud
        enabled={handTrackingEnabled}
        paused={cameraModalOpen}
        theme={settings.reactorTheme}
        poseRef={handPoseRef}
        onStop={() => setHandTrackingEnabled(false)}
        onFlickPulse={triggerPulse}
        onGestureWake={() => {
          audioEngine.ensureContext();
          if (!isMicEnabled) {
            void startListening({ immediateWake: true });
          } else if (assistantState === 'listening') {
            enterAwakeWindow(AWAKE_TIMEOUT_MS, {
              playChime: true,
              promptText: 'Hand wake detected. Speak your command…',
            });
          } else {
            triggerPulse();
          }
        }}
        onError={(msg) => setErrorBanner(msg)}
      />

      <VisionScannerModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        onAnalyze={handleAnalyzeVision}
      />
    </div>
  );
}
