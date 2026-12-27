export type AssistantState =
  | 'idle'
  | 'listening'
  | 'awake'
  | 'thinking'
  | 'speaking'
  | 'error';

export type VoiceEngine = 'studio' | 'fish' | 'browser';
export type FishModelId = 's3-pro' | 's3-pro-free' | 's2.1-pro' | 's2-pro';
export type StudioVoiceName = 'Charon' | 'Fenrir' | 'Puck' | 'Kore' | 'Zephyr';

export interface FishVoiceModel {
  id: string;
  title: string;
  description: string;
  language: string;
  tags: string[];
}
export type VoiceDspPreset = 'hud' | 'deep' | 'clean';
export type ListeningMode = 'wake' | 'direct';
export type FormOfAddress = 'sir' | 'maam' | 'none';
export type PanelTab = 'transcript' | 'matrix' | 'orb' | 'tools' | 'voice';
export type ReactorTheme = 'crimson' | 'overdrive' | 'gold' | 'cobalt' | 'stealth';
export type ReactorCoreStyle = 'neural' | 'reactor' | 'holo' | 'triangle' | 'plasma';
export type ReasoningLens = 'unified' | 'grok' | 'claude' | 'chatgpt';

export type ConclusionCategory =
  | 'most_likely'
  | 'optimistic'
  | 'alternative'
  | 'risk'
  | 'wildcard';

export type ConclusionRiskLevel = 'low' | 'moderate' | 'high';

export interface ConclusionItem {
  id: string;
  index: number;
  title: string;
  category: ConclusionCategory;
  probability: number; // integer 1..100, normalized to sum to 100
  risk: ConclusionRiskLevel;
  reasoning: string;
  keyFactor: string;
  nextStep: string;
}

export interface ConclusionAnalysis {
  id: string;
  question: string;
  createdAt: string;
  model: string;
  summary: string;
  verdict: string;
  confidenceLabel: string;
  conclusions: ConclusionItem[];
  assumptions: string[];
  spokenReply: string;
}

export type HandGestureKind =
  | 'none'
  | 'open'
  | 'pinch'
  | 'fist'
  | 'peace'
  | 'two-hand'
  | 'motion';

export type HandTrackerEngine = 'loading' | 'mediapipe' | 'motion' | 'error';

export interface HandPoseState {
  active: boolean; // hand tracking enabled
  detected: boolean; // hand currently seen
  x: number; // -1 (left) .. 1 (right), mirrored
  y: number; // -1 (up) .. 1 (down)
  scale: number; // ~0.74 .. 1.36
  roll: number; // radians wrist tilt
  vx: number; // smoothed horizontal velocity
  vy: number; // smoothed vertical velocity
  spinImpulse: number; // pending rotational kick consumed by reactor loop
  pinching: boolean;
  gesture: HandGestureKind;
  energyBoost: number; // 0 .. 0.48
  lastSeenAt: number;
  offsetX: number; // persistent grabbed stage offset (-1..1)
  offsetY: number; // persistent grabbed stage offset (-1..1)
}

export function createInitialHandPose(): HandPoseState {
  return {
    active: false,
    detected: false,
    x: 0,
    y: 0,
    scale: 1,
    roll: 0,
    vx: 0,
    vy: 0,
    spinImpulse: 0,
    pinching: false,
    gesture: 'none',
    energyBoost: 0,
    lastSeenAt: 0,
    offsetX: 0,
    offsetY: 0,
  };
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface JarvisActionRecord {
  type:
    | 'set_timer'
    | 'manage_timer'
    | 'set_alarm'
    | 'cancel_alarm'
    | 'control_stopwatch'
    | 'manage_task'
    | 'add_note'
    | 'control_interface';
  payload: Record<string, unknown>;
  summary: string;
}

export interface TranscriptMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  trigger?: 'wake' | 'direct' | 'text' | 'followup' | 'vision' | 'alert';
  voiceUsed?: 'studio' | 'fish' | 'browser';
  audioUrl?: string;
  imagePreview?: string;
  actions?: string[];
  sources?: GroundingSource[];
}

export interface JarvisTimer {
  id: string;
  label: string;
  totalMs: number;
  remainingMs: number;
  endAt: number | null; // epoch ms while running
  status: 'running' | 'paused' | 'ringing';
  createdAt: number;
}

export interface JarvisAlarm {
  id: string;
  time24: string; // HH:MM
  label: string;
  enabled: boolean;
  lastTriggeredDate?: string; // YYYY-MM-DD so it fires once per day
  ringing?: boolean;
}

export interface JarvisTask {
  id: string;
  text: string;
  done: boolean;
  createdAt: string;
}

export interface JarvisNote {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

export interface WeatherSnapshot {
  location: string;
  country: string;
  temperatureC: number;
  temperatureF: number;
  feelsLikeC: number;
  feelsLikeF: number;
  humidity: number;
  windKph: number;
  windMph: number;
  condition: string;
  highC: number;
  lowC: number;
  highF: number;
  lowF: number;
  observedAt: string;
}

export interface CalcHistoryItem {
  id: string;
  expression: string;
  result: string;
  timestamp: string;
}

export interface DeviceDiagnostics {
  online: boolean;
  connectionType: string | null;
  batteryPercent: number | null;
  batteryCharging: boolean | null;
  cpuCores: number | null;
  memoryGb: number | null;
  screen: string;
  timezone: string;
}

export interface WorldClockCity {
  id: string;
  label: string;
  timezone: string;
}

export interface JarvisSettings {
  voiceEngine: VoiceEngine;
  studioVoice: StudioVoiceName;
  fishVoiceId: string;
  fishVoiceLabel: string;
  fishModel: FishModelId;
  voiceDsp: VoiceDspPreset;
  browserVoiceURI: string;
  speechRate: number;
  speechPitch: number;
  vocalResonance: boolean;
  soundChimes: boolean;
  ambientHum: boolean;
  webSearchEnabled: boolean;
  reactorTheme: ReactorTheme;
  reactorStyle: ReactorCoreStyle;
  reactorGlow: number;
  reactorSpeed: number;
  reactorCoils: number;
  reasoningLens: ReasoningLens;
  listeningMode: ListeningMode;
  followUpWindow: boolean;
  muteOutput: boolean;
  formOfAddress: FormOfAddress;
  recognitionLang: string;
  customWakeWords: string[];
  worldClocks: WorldClockCity[];
  tempUnit: 'C' | 'F';
}

export const DEFAULT_WORLD_CLOCKS: WorldClockCity[] = [
  { id: 'malibu', label: 'Malibu', timezone: 'America/Los_Angeles' },
  { id: 'ny', label: 'New York', timezone: 'America/New_York' },
  { id: 'london', label: 'London', timezone: 'Europe/London' },
  { id: 'tokyo', label: 'Tokyo', timezone: 'Asia/Tokyo' },
];

export const DEFAULT_SETTINGS: JarvisSettings = {
  voiceEngine: 'studio',
  studioVoice: 'Charon',
  fishVoiceId: '',
  fishVoiceLabel: '',
  fishModel: 's3-pro',
  voiceDsp: 'hud',
  browserVoiceURI: '',
  speechRate: 0.96,
  speechPitch: 0.84,
  vocalResonance: true,
  soundChimes: true,
  ambientHum: false,
  webSearchEnabled: false,
  reactorTheme: 'crimson',
  reactorStyle: 'neural',
  reactorGlow: 1.12,
  reactorSpeed: 1.0,
  reactorCoils: 10,
  reasoningLens: 'unified',
  listeningMode: 'wake',
  followUpWindow: true,
  muteOutput: false,
  formOfAddress: 'sir',
  recognitionLang: 'en-US',
  customWakeWords: ['jarvis', 'hey jarvis', 'okay jarvis'],
  worldClocks: DEFAULT_WORLD_CLOCKS,
  tempUnit: 'C',
};

export const REACTOR_THEMES: Array<{
  id: ReactorTheme;
  label: string;
  swatch: string;
  note: string;
}> = [
  { id: 'crimson', label: 'Crimson', swatch: '#ef4444', note: 'Signature red arc core' },
  { id: 'overdrive', label: 'Overdrive', swatch: '#ff5a1f', note: 'Molten crimson-amber surge' },
  { id: 'gold', label: 'Gold', swatch: '#f59e0b', note: 'Warm Mark titanium-gold' },
  { id: 'cobalt', label: 'Cobalt', swatch: '#38bdf8', note: 'Classic Mark III blue' },
  { id: 'stealth', label: 'Stealth', swatch: '#991b1b', note: 'Low-glare deep ruby' },
];

export const REACTOR_STYLES: Array<{
  id: ReactorCoreStyle;
  label: string;
  note: string;
}> = [
  { id: 'neural', label: 'Neural Orb', note: '3D dotted AI synaptic matrix' },
  { id: 'reactor', label: 'Mark III', note: 'Machined coils & plasma torus' },
  { id: 'holo', label: 'Holo Ring', note: 'Sleek neon HUD concentric orb' },
  { id: 'triangle', label: 'Mark VI', note: 'Triangular palladium core' },
  { id: 'plasma', label: 'Plasma Orb', note: 'Multi-axis orbital rings & sparks' },
];

export const REASONING_LENSES: Array<{
  id: ReasoningLens;
  label: string;
  note: string;
}> = [
  { id: 'unified', label: 'Fusion', note: 'Blends Grok, Claude & ChatGPT strengths' },
  { id: 'grok', label: 'Grok', note: 'Direct, candid, first-principles edge' },
  { id: 'claude', label: 'Claude', note: 'Nuanced, structured, rigorous critique' },
  { id: 'chatgpt', label: 'ChatGPT', note: 'Versatile, clear, pragmatic guidance' },
];

export const FISH_MODELS: Array<{
  id: FishModelId;
  label: string;
  note: string;
}> = [
  { id: 's3-pro', label: 'S3 Pro', note: 'Latest expressive Fish Audio model' },
  { id: 's3-pro-free', label: 'S3 Free', note: 'Lightweight S3 free-tier model' },
  { id: 's2.1-pro', label: 'S2.1 Pro', note: 'Balanced low-latency speech' },
  { id: 's2-pro', label: 'S2 Pro', note: 'Classic Fish Audio v2 model' },
];

export const VOICE_DSP_PRESETS: Array<{
  id: VoiceDspPreset;
  label: string;
  note: string;
}> = [
  { id: 'hud', label: 'OG Mark HUD', note: 'Crisp helmet-chamber shimmer & baritone warmth' },
  { id: 'deep', label: 'Deep Core', note: 'Lowered armored bass-baritone resonance' },
  { id: 'clean', label: 'Studio Clean', note: 'Pure British broadcast clarity' },
];

export const STUDIO_VOICES: Array<{
  id: StudioVoiceName;
  label: string;
  character: string;
}> = [
  {
    id: 'Charon',
    label: 'OG Mark III · Charon',
    character: 'Refined British butler mid-baritone',
  },
  {
    id: 'Fenrir',
    label: 'Deep Armor · Fenrir',
    character: 'Commanding British bass-baritone',
  },
  {
    id: 'Puck',
    label: 'Workshop Wit · Puck',
    character: 'Sleek Oxford tenor-baritone',
  },
  {
    id: 'Kore',
    label: 'Protocol · Kore',
    character: 'Cool analytical British clarity',
  },
  {
    id: 'Zephyr',
    label: 'Velvet Core · Zephyr',
    character: 'Calm unhurried mid-register',
  },
];

export function formatTimerMs(ms: number): string {
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatStopwatchMs(ms: number): string {
  const total = Math.max(0, Math.floor(ms));
  const mins = Math.floor(total / 60000);
  const secs = Math.floor((total % 60000) / 1000);
  const centis = Math.floor((total % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}
