import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Bell,
  BrainCircuit,
  Calculator,
  CloudSun,
  ExternalLink,
  Globe,
  Loader2,
  Orbit,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import {
  FISH_MODELS,
  REACTOR_STYLES,
  REACTOR_THEMES,
  REASONING_LENSES,
  STUDIO_VOICES,
  VOICE_DSP_PRESETS,
  type CalcHistoryItem,
  type ConclusionAnalysis,
  type ConclusionCategory,
  type FishVoiceModel,
  type FormOfAddress,
  type JarvisNote,
  type JarvisSettings,
  type PanelTab,
  type TranscriptMessage,
  type VoiceEngine,
  type WeatherSnapshot,
} from '../types';
import { HudPanel } from './HudPanel';

interface FeedHudPanelProps {
  activeTab: PanelTab;
  onChangeTab: (tab: PanelTab) => void;
  messages: TranscriptMessage[];
  activeSpeakingId: string | null;
  onReplay: (msg: TranscriptMessage) => void;
  onClearTranscript: () => void;
  onQuickPrompt: (prompt: string) => void;
  weather: WeatherSnapshot | null;
  onFetchWeather: (city: string) => Promise<void>;
  calcHistory: CalcHistoryItem[];
  onRunCalculation: (expr: string) => Promise<void>;
  notes: JarvisNote[];
  onAddNote: (title: string, content: string) => void;
  onDeleteNote: (id: string) => void;
  settings: JarvisSettings;
  browserVoices: SpeechSynthesisVoice[];
  isTestingVoice: boolean;
  onUpdateSetting: <K extends keyof JarvisSettings>(key: K, value: JarvisSettings[K]) => void;
  onTestVoice: () => void;
  handTrackingEnabled: boolean;
  onToggleHandTracking: () => void;
  onPulseOrb: () => void;
  onSpinOrb: () => void;
  analysis: ConclusionAnalysis | null;
  isAnalyzing: boolean;
  activeConclusionIndex: number | null;
  onSelectConclusion: (index: number | null) => void;
  onRunAnalysis: (question: string) => void;
  onClearAnalysis: () => void;
  onSpeakText: (text: string) => void;
  fishConfigured: boolean;
  className?: string;
}

const STARTER_PROMPTS = [
  'Compare Grok, Claude, and ChatGPT for coding',
  'Set a 2 minute timer for tea',
  'What is the weather in London?',
  'Give me a quick system briefing',
];

const MATRIX_PROMPTS = [
  'Compare Grok vs Claude vs ChatGPT — which wins for an AI startup?',
  'Should I launch a startup now or keep my day job?',
  'What happens if AI automates half of desk jobs by 2030?',
];

const CATEGORY_META: Record<
  ConclusionCategory,
  { label: string; barClass: string; textClass: string }
> = {
  most_likely: {
    label: 'Most Likely',
    barClass: 'bg-gradient-to-r from-red-600 to-rose-400',
    textClass: 'text-rose-200 border-red-400/60 bg-red-600/25',
  },
  optimistic: {
    label: 'Best Case',
    barClass: 'bg-gradient-to-r from-emerald-600 to-emerald-400',
    textClass: 'text-emerald-200 border-emerald-400/50 bg-emerald-600/20',
  },
  alternative: {
    label: 'Alternative',
    barClass: 'bg-gradient-to-r from-sky-600 to-cyan-400',
    textClass: 'text-sky-200 border-sky-400/50 bg-sky-600/20',
  },
  risk: {
    label: 'Key Risk',
    barClass: 'bg-gradient-to-r from-amber-600 to-amber-400',
    textClass: 'text-amber-200 border-amber-400/50 bg-amber-600/20',
  },
  wildcard: {
    label: 'Wildcard',
    barClass: 'bg-gradient-to-r from-fuchsia-600 to-pink-400',
    textClass: 'text-fuchsia-200 border-fuchsia-400/50 bg-fuchsia-600/20',
  },
};

export function FeedHudPanel({
  activeTab,
  onChangeTab,
  messages,
  activeSpeakingId,
  onReplay,
  onClearTranscript,
  onQuickPrompt,
  weather,
  onFetchWeather,
  calcHistory,
  onRunCalculation,
  notes,
  onAddNote,
  onDeleteNote,
  settings,
  browserVoices,
  isTestingVoice,
  onUpdateSetting,
  onTestVoice,
  handTrackingEnabled,
  onToggleHandTracking,
  onPulseOrb,
  onSpinOrb,
  analysis,
  isAnalyzing,
  activeConclusionIndex,
  onSelectConclusion,
  onRunAnalysis,
  onClearAnalysis,
  onSpeakText,
  fishConfigured,
  className = '',
}: FeedHudPanelProps) {
  const [cityInput, setCityInput] = useState('');
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherErr, setWeatherErr] = useState<string | null>(null);
  const [exprInput, setExprInput] = useState('');
  const [calcErr, setCalcErr] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [newWakeWord, setNewWakeWord] = useState('');
  const [matrixInput, setMatrixInput] = useState('');
  const [fishQuery, setFishQuery] = useState('Jarvis');
  const [fishSelfOnly, setFishSelfOnly] = useState(false);
  const [fishResults, setFishResults] = useState<FishVoiceModel[]>([]);
  const [fishSearching, setFishSearching] = useState(false);
  const [fishSearchErr, setFishSearchErr] = useState<string | null>(null);
  const [clockTick, setClockTick] = useState(() => Date.now());

  useEffect(() => {
    if (activeTab !== 'tools') return;
    const id = window.setInterval(() => setClockTick(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, [activeTab]);

  const handleWeatherSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = cityInput.trim();
    if (!q) return;
    setWeatherLoading(true);
    setWeatherErr(null);
    try {
      await onFetchWeather(q);
      setCityInput('');
    } catch (err) {
      setWeatherErr(err instanceof Error ? err.message : 'Unable to fetch weather.');
    } finally {
      setWeatherLoading(false);
    }
  };

  const handleCalcSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = exprInput.trim();
    if (!q) return;
    setCalcErr(null);
    try {
      await onRunCalculation(q);
      setExprInput('');
    } catch (err) {
      setCalcErr(err instanceof Error ? err.message : 'Invalid expression.');
    }
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    const c = noteText.trim();
    if (!c) return;
    onAddNote('Note', c);
    setNoteText('');
  };

  const handleAddWakeWord = (e: React.FormEvent) => {
    e.preventDefault();
    const w = newWakeWord.trim().toLowerCase();
    if (w.length < 2) return;
    if (!settings.customWakeWords.includes(w)) {
      onUpdateSetting('customWakeWords', [...settings.customWakeWords, w]);
    }
    setNewWakeWord('');
  };

  const handleMatrixSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = matrixInput.trim();
    if (!q || isAnalyzing) return;
    onRunAnalysis(q);
    setMatrixInput('');
  };

  const handleSearchFishVoices = async (overrideSelf?: boolean) => {
    if (!fishConfigured) return;
    const useSelf = typeof overrideSelf === 'boolean' ? overrideSelf : fishSelfOnly;
    setFishSearching(true);
    setFishSearchErr(null);
    try {
      const params = new URLSearchParams();
      if (fishQuery.trim()) params.set('q', fishQuery.trim());
      if (useSelf) params.set('self', 'true');
      const res = await fetch(`/api/jarvis/fish-voices?${params.toString()}`);
      const data = (await res.json()) as { items?: FishVoiceModel[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Search failed (${res.status}).`);
      }
      setFishResults(Array.isArray(data.items) ? data.items : []);
      if (!data.items || data.items.length === 0) {
        setFishSearchErr(
          useSelf ? 'No custom voices found in your workspace.' : 'No matching Fish Audio voices.'
        );
      }
    } catch (err) {
      setFishSearchErr(err instanceof Error ? err.message : 'Unable to search Fish Audio.');
    } finally {
      setFishSearching(false);
    }
  };

  const panelTitle =
    activeTab === 'transcript'
      ? 'Activity Feed'
      : activeTab === 'matrix'
      ? 'All Conclusions'
      : activeTab === 'tools'
      ? 'World & Utilities'
      : activeTab === 'orb'
      ? 'Orb Creator'
      : 'OG Voice Studio';

  const panelIcon =
    activeTab === 'transcript' ? (
      <Bell className="w-4 h-4" />
    ) : activeTab === 'matrix' ? (
      <BrainCircuit className="w-4 h-4" />
    ) : activeTab === 'tools' ? (
      <Globe className="w-4 h-4" />
    ) : activeTab === 'orb' ? (
      <Orbit className="w-4 h-4" />
    ) : (
      <Volume2 className="w-4 h-4" />
    );

  const footer =
    activeTab === 'transcript' ? (
      messages.length > 0 ? (
        <button
          type="button"
          onClick={onClearTranscript}
          className="w-full flex items-center justify-center gap-1.5 py-0.5 text-xs font-medium text-[#ff4c58] hover:text-red-200 transition-colors cursor-pointer"
        >
          Clear Feed
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onChangeTab('voice')}
          className="w-full flex items-center justify-center gap-1.5 py-0.5 text-xs font-medium text-[#ff4c58] hover:text-red-200 transition-colors cursor-pointer"
        >
          Tune OG Jarvis Voice
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )
    ) : activeTab === 'voice' ? (
      <button
        type="button"
        onClick={onTestVoice}
        disabled={settings.muteOutput}
        className="w-full flex items-center justify-center gap-1.5 py-0.5 text-xs font-semibold text-[#ff4c58] hover:text-red-200 disabled:opacity-40 transition-colors cursor-pointer"
      >
        {settings.muteOutput ? (
          <VolumeX className="w-3.5 h-3.5" />
        ) : isTestingVoice ? (
          <Square className="w-3 h-3 fill-current" />
        ) : (
          <Play className="w-3.5 h-3.5" />
        )}
        {isTestingVoice ? 'Stop Voice Test' : 'Audition OG Jarvis Voice'}
      </button>
    ) : activeTab === 'matrix' ? (
      analysis ? (
        <div className="w-full flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSpeakText(analysis.spokenReply)}
            className="inline-flex items-center gap-1.5 py-0.5 text-xs font-semibold text-[#ff4c58] hover:text-red-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3 h-3" />
            Read Verdict
          </button>
          <button
            type="button"
            onClick={onClearAnalysis}
            className="py-0.5 text-xs text-[#9b8d91] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            Clear
          </button>
        </div>
      ) : (
        <span className="block text-center py-0.5 text-[11px] text-[#9b8d91]">
          5 probability-weighted scenarios via Gemini
        </span>
      )
    ) : activeTab === 'orb' ? (
      <button
        type="button"
        onClick={onPulseOrb}
        className="w-full flex items-center justify-center gap-1.5 py-0.5 text-xs font-semibold text-[#ff4c58] hover:text-red-200 transition-colors cursor-pointer"
      >
        <Zap className="w-3.5 h-3.5" />
        Pulse Shockwave
      </button>
    ) : (
      <button
        type="button"
        onClick={() => onChangeTab('transcript')}
        className="w-full flex items-center justify-center gap-1.5 py-0.5 text-xs font-medium text-[#ff4c58] hover:text-red-200 transition-colors cursor-pointer"
      >
        Back to Activity Feed
        <ArrowRight className="w-3.5 h-3.5" />
      </button>
    );

  const visibleMessages = [...messages].reverse();

  return (
    <HudPanel
      title={panelTitle}
      icon={panelIcon}
      theme={settings.reactorTheme}
      footer={footer}
      className={className}
    >
      {/* Glowing red segmented tabs */}
      <div className="grid grid-cols-5 gap-1 px-2.5 pt-2.5 pb-2 shrink-0">
        {(
          [
            { id: 'transcript', label: 'Feed' },
            { id: 'matrix', label: 'Matrix' },
            { id: 'orb', label: 'Orb' },
            { id: 'tools', label: 'World' },
            { id: 'voice', label: 'Voice' },
          ] as Array<{ id: PanelTab; label: string }>
        ).map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeTab(item.id)}
              className={`py-1.5 px-1 text-[10.5px] font-medium rounded transition-all cursor-pointer whitespace-nowrap shrink-0 ${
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

      {/* Scroll body */}
      <div className="flex-1 min-h-0 overflow-y-auto jarvis-scroll px-3.5 pb-2">
        {activeTab === 'transcript' && (
          <>
            {visibleMessages.length === 0 ? (
              <div className="py-2 space-y-2">
                <p className="text-[11px] text-[#9b8d91] leading-relaxed">
                  Tap <span className="text-white font-medium">Tap to Talk</span> to speak right
                  away, or enable <span className="text-white font-medium">Voice Command</span> for
                  hands-free “Hey Jarvis”.
                </p>
                <div className="divide-y divide-red-500/15 border-t border-red-500/15">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onQuickPrompt(prompt)}
                      className="w-full py-2 flex items-center justify-between gap-2 text-left text-xs text-[#e0d5d8] hover:text-white group cursor-pointer"
                    >
                      <span className="truncate">{prompt}</span>
                      <ArrowRight className="w-3 h-3 text-red-400/60 group-hover:text-red-300 shrink-0 transition-transform group-hover:translate-x-0.5" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-red-500/15">
                {visibleMessages.map((msg) => {
                  const isModel = msg.role === 'model';
                  const isPlaying = activeSpeakingId === msg.id;
                  return (
                    <li key={msg.id} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-display text-[11px] font-semibold tracking-wider ${
                            isModel ? 'text-[#ff4c58]' : 'text-[#cfc4c8]'
                          }`}
                        >
                          {isModel ? 'J.A.R.V.I.S.' : 'YOU'}
                          {msg.trigger === 'alert' && ' · ALERT'}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          {isModel && (
                            <button
                              type="button"
                              onClick={() => onReplay(msg)}
                              aria-label={isPlaying ? 'Stop voice replay' : 'Replay reply'}
                              className="text-[10.5px] text-[#a89ca0] hover:text-red-300 inline-flex items-center gap-1 cursor-pointer"
                            >
                              {isPlaying ? (
                                <Square className="w-2.5 h-2.5 fill-current text-red-400" />
                              ) : (
                                <Play className="w-2.5 h-2.5" />
                              )}
                            </button>
                          )}
                          <span className="text-[10px] font-mono tabular-nums text-[#85787c]">
                            {msg.timestamp}
                          </span>
                        </div>
                      </div>
                      {msg.imagePreview && (
                        <img
                          src={msg.imagePreview}
                          alt="Visual scanner frame"
                          className="w-20 h-14 object-cover rounded border border-red-500/30 my-1"
                        />
                      )}
                      <p
                        className={`text-xs leading-relaxed ${
                          isModel ? 'text-[#f2ebed]' : 'text-[#b7aab0]'
                        }`}
                      >
                        {msg.text}
                      </p>
                      {msg.actions && msg.actions.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {msg.actions.map((act, i) => (
                            <span
                              key={`${act}-${i}`}
                              className="text-[10px] font-mono text-red-200/90 bg-red-950/50 border border-red-500/30 px-1.5 py-0.5 rounded"
                            >
                              {act}
                            </span>
                          ))}
                        </div>
                      )}
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="flex flex-wrap gap-x-2.5 gap-y-1 pt-0.5">
                          {msg.sources.map((s) => (
                            <a
                              key={s.uri}
                              href={s.uri}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-[10px] text-red-300/85 hover:text-red-200 underline underline-offset-2"
                            >
                              {s.title}
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}

        {activeTab === 'matrix' && (
          <div className="space-y-3 py-1">
            {/* Multi-AI Knowledge & Reasoning Lens (Fusion / Grok / Claude / ChatGPT) */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-medium text-[#b5a7ab]">AI Reasoning Lens</span>
                <span className="font-mono text-[#ff5c66]">
                  {settings.reasoningLens === 'unified'
                    ? 'All 3 Merged'
                    : REASONING_LENSES.find((l) => l.id === settings.reasoningLens)?.label}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {REASONING_LENSES.map((lens) => {
                  const active = settings.reasoningLens === lens.id;
                  return (
                    <button
                      key={lens.id}
                      type="button"
                      title={lens.note}
                      onClick={() => onUpdateSetting('reasoningLens', lens.id)}
                      className={`py-1 px-1 rounded text-[10px] font-medium border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-red-600/35 border-red-400 text-white shadow-[0_0_8px_rgba(255,34,48,0.35)]'
                          : 'bg-black/45 border-red-500/20 text-[#a89ca0] hover:text-white'
                      }`}
                    >
                      {lens.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <form onSubmit={handleMatrixSubmit} className="flex gap-1.5">
              <input
                type="text"
                value={matrixInput}
                onChange={(e) => setMatrixInput(e.target.value)}
                placeholder="Ask any decision or scenario…"
                disabled={isAnalyzing}
                className="flex-1 min-w-0 bg-black/75 border border-red-500/35 focus:border-red-400 rounded px-2.5 py-1.5 text-xs text-white placeholder:text-[#6f6367] focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={isAnalyzing || !matrixInput.trim()}
                className="px-2.5 py-1.5 bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                {isAnalyzing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3" />
                )}
                {isAnalyzing ? 'Running' : 'Analyze'}
              </button>
            </form>

            {isAnalyzing && (
              <div className="px-3 py-3 rounded bg-red-950/35 border border-red-500/35 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-medium text-white">
                  <Loader2 className="w-3.5 h-3.5 text-[#ff4c58] animate-spin shrink-0" />
                  <span>Computing all possible conclusions…</span>
                </div>
                <p className="text-[10.5px] text-[#a89ca0] leading-snug">
                  Weighing likely outcomes, upside paths, risks, and wildcards across the neural orb.
                </p>
              </div>
            )}

            {!analysis && !isAnalyzing && (
              <div className="space-y-2 pt-0.5">
                <p className="text-[11px] text-[#a89ca0] leading-relaxed">
                  Enter any dilemma, question, or prediction — or say{' '}
                  <span className="text-white font-medium">“all possible conclusions”</span> — to map
                  5 probability-weighted outcomes directly onto the 3D dotted orb.
                </p>
                <div className="divide-y divide-red-500/15 border-t border-red-500/15">
                  {MATRIX_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onRunAnalysis(q)}
                      className="w-full py-2 flex items-center justify-between gap-2 text-left text-[11.5px] text-[#e0d5d8] hover:text-white group cursor-pointer"
                    >
                      <span className="leading-snug">{q}</span>
                      <ArrowRight className="w-3 h-3 text-red-400/70 group-hover:text-red-300 shrink-0 transition-transform group-hover:translate-x-0.5" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {analysis && (
              <div className="space-y-2.5">
                {/* Question & Verdict */}
                <div className="p-2.5 rounded bg-red-950/30 border border-red-500/35 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                    <span className="text-[#ff5c66] uppercase tracking-wider truncate">
                      {analysis.confidenceLabel}
                    </span>
                    <span className="text-[#8d7f84] tabular-nums shrink-0">
                      {analysis.createdAt}
                    </span>
                  </div>
                  <p className="text-[11.5px] font-semibold text-white leading-snug">
                    {analysis.question}
                  </p>
                  <p className="text-[11px] text-[#dfd5d8] leading-snug">
                    <span className="text-[#ff5c66] font-semibold">Verdict: </span>
                    {analysis.verdict}
                  </p>
                </div>

                {/* Ranked Conclusions List */}
                <ul className="space-y-2">
                  {analysis.conclusions.map((item) => {
                    const meta = CATEGORY_META[item.category] ?? CATEGORY_META.alternative;
                    const selected = activeConclusionIndex === item.index;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => onSelectConclusion(selected ? null : item.index)}
                          className={`w-full text-left p-2 rounded border transition-all cursor-pointer space-y-1.5 ${
                            selected
                              ? 'bg-red-950/55 border-red-400 shadow-[0_0_12px_rgba(255,34,48,0.3)]'
                              : 'bg-black/50 border-red-500/20 hover:border-red-400/55'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`w-4 h-4 rounded-full text-[9.5px] font-mono font-bold inline-flex items-center justify-center shrink-0 ${
                                  selected
                                    ? 'bg-red-500 text-white'
                                    : 'bg-white/10 text-[#f2ebed]'
                                }`}
                              >
                                {item.index}
                              </span>
                              <span className="text-[11.5px] font-semibold text-white leading-tight truncate">
                                {item.title}
                              </span>
                            </div>
                            <span className="font-mono text-xs font-bold tabular-nums text-white shrink-0">
                              {item.probability}%
                            </span>
                          </div>

                          {/* Probability bar */}
                          <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${meta.barClass}`}
                              style={{ width: `${Math.max(4, item.probability)}%` }}
                            />
                          </div>

                          <div className="flex items-center justify-between gap-2 text-[9.5px]">
                            <span
                              className={`px-1.5 py-0.5 rounded border font-medium whitespace-nowrap ${meta.textClass}`}
                            >
                              {meta.label}
                            </span>
                            <span className="font-mono text-[#9b8d91] uppercase whitespace-nowrap">
                              Risk: {item.risk}
                            </span>
                          </div>

                          <p className="text-[11px] text-[#d8ccd0] leading-snug">
                            {item.reasoning}
                          </p>

                          {selected && (
                            <div className="pt-1.5 border-t border-red-500/20 space-y-1 text-[10.5px]">
                              <p className="text-[#c9bcc0] leading-snug">
                                <span className="text-red-300 font-medium">Key trigger: </span>
                                {item.keyFactor}
                              </p>
                              <p className="text-[#e6dcdf] leading-snug">
                                <span className="text-red-300 font-medium">Next move: </span>
                                {item.nextStep}
                              </p>
                            </div>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {/* Key Variables / Assumptions */}
                {analysis.assumptions.length > 0 && (
                  <div className="pt-2 border-t border-red-500/15 space-y-1">
                    <span className="block text-[10px] font-mono uppercase tracking-wider text-[#9b8d91]">
                      Pivotal Variables
                    </span>
                    <ul className="space-y-1 text-[10.5px] text-[#c2b5b9] leading-snug">
                      {analysis.assumptions.map((a, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="text-[#ff4c58] shrink-0">·</span>
                          <span>{a}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'tools' && (
          <div className="space-y-3.5 py-1">
            {/* Live Weather */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-white">
                  <CloudSun className="w-3.5 h-3.5 text-red-400" />
                  Weather
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSetting('tempUnit', settings.tempUnit === 'C' ? 'F' : 'C')
                  }
                  className="font-mono text-[10.5px] text-red-300 hover:text-white cursor-pointer"
                >
                  °{settings.tempUnit}
                </button>
              </div>
              <form onSubmit={handleWeatherSubmit} className="flex gap-1.5">
                <input
                  type="text"
                  value={cityInput}
                  onChange={(e) => setCityInput(e.target.value)}
                  placeholder="City (e.g. London, Tokyo)"
                  className="flex-1 min-w-0 bg-black/70 border border-red-500/30 rounded px-2 py-1 text-xs text-white placeholder:text-[#6f6367]"
                />
                <button
                  type="submit"
                  disabled={weatherLoading || !cityInput.trim()}
                  className="px-2 py-1 bg-red-600/80 hover:bg-red-500 disabled:opacity-40 text-white rounded text-xs cursor-pointer shrink-0"
                  aria-label="Search weather"
                >
                  <Search className="w-3.5 h-3.5" />
                </button>
              </form>
              {weatherErr && <p className="text-[10.5px] text-red-300">{weatherErr}</p>}
              {weather && (
                <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-red-950/30 border border-red-500/25 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-white truncate">{weather.location}</p>
                    <p className="text-[10.5px] text-[#a89ca0] truncate">{weather.condition}</p>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <p className="text-sm font-semibold text-white">
                      {settings.tempUnit === 'C'
                        ? `${weather.temperatureC}°C`
                        : `${weather.temperatureF}°F`}
                    </p>
                    <p className="text-[10px] text-[#9b8d91]">{weather.humidity}% RH</p>
                  </div>
                </div>
              )}
            </div>

            {/* World Clock */}
            <div className="space-y-1.5 pt-2 border-t border-red-500/15">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white">
                <Globe className="w-3.5 h-3.5 text-red-400" />
                World Clock
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {settings.worldClocks.map((c) => {
                  let timeStr = '--:--';
                  try {
                    timeStr = new Date(clockTick).toLocaleTimeString([], {
                      timeZone: c.timezone,
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                  } catch {
                    timeStr = '--:--';
                  }
                  return (
                    <div
                      key={c.id}
                      className="flex items-center justify-between px-2 py-1 rounded bg-white/[0.03] border border-red-500/15 text-[11px]"
                    >
                      <span className="text-[#bfb3b7] truncate">{c.label}</span>
                      <span className="font-mono text-white tabular-nums shrink-0">{timeStr}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Quick Calculator */}
            <div className="space-y-1.5 pt-2 border-t border-red-500/15">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white">
                <Calculator className="w-3.5 h-3.5 text-red-400" />
                Calculator
              </span>
              <form onSubmit={handleCalcSubmit} className="flex gap-1.5">
                <input
                  type="text"
                  value={exprInput}
                  onChange={(e) => setExprInput(e.target.value)}
                  placeholder="sqrt(144) * 3.14"
                  className="flex-1 min-w-0 bg-black/70 border border-red-500/30 rounded px-2 py-1 text-xs font-mono text-white placeholder:text-[#6f6367]"
                />
                <button
                  type="submit"
                  disabled={!exprInput.trim()}
                  className="px-2.5 py-1 bg-red-600/80 hover:bg-red-500 disabled:opacity-40 text-white rounded text-xs font-mono cursor-pointer shrink-0"
                >
                  =
                </button>
              </form>
              {calcErr && <p className="text-[10.5px] text-red-300">{calcErr}</p>}
              {calcHistory.slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#d8ccd0]"
                >
                  <span className="truncate text-[#9b8d91]">{item.expression}</span>
                  <span className="text-red-300 shrink-0">= {item.result}</span>
                </div>
              ))}
            </div>

            {/* Quick Notes */}
            <div className="space-y-1.5 pt-2 border-t border-red-500/15">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white">
                <StickyNote className="w-3.5 h-3.5 text-red-400" />
                Workshop Notes
              </span>
              <form onSubmit={handleAddNote} className="flex gap-1.5">
                <input
                  type="text"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Save quick note…"
                  maxLength={240}
                  className="flex-1 min-w-0 bg-black/70 border border-red-500/30 rounded px-2 py-1 text-xs text-white placeholder:text-[#6f6367]"
                />
                <button
                  type="submit"
                  disabled={!noteText.trim()}
                  className="px-2 py-1 bg-white/[0.08] hover:bg-red-600/60 disabled:opacity-40 text-white rounded cursor-pointer shrink-0"
                  aria-label="Add note"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
              {notes.slice(0, 4).map((n) => (
                <div
                  key={n.id}
                  className="flex items-start justify-between gap-2 text-[11px] py-1 border-b border-red-500/10"
                >
                  <p className="text-[#d4c8cc] leading-snug break-words min-w-0">{n.content}</p>
                  <button
                    type="button"
                    onClick={() => onDeleteNote(n.id)}
                    aria-label="Delete note"
                    className="text-[#7c6e72] hover:text-red-400 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'orb' && (
          <div className="space-y-3 py-1">
            {/* Core Geometry Presets */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="font-medium text-[#b5a7ab]">Core Design</span>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSetting('reactorStyle', 'neural');
                    onUpdateSetting('reactorTheme', 'crimson');
                    onUpdateSetting('reactorGlow', 1.12);
                    onUpdateSetting('reactorSpeed', 1.0);
                    onUpdateSetting('reactorCoils', 10);
                    onPulseOrb();
                  }}
                  className="inline-flex items-center gap-1 text-[10px] text-[#9b8d91] hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  Reset
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {REACTOR_STYLES.map((style) => {
                  const active = settings.reactorStyle === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => {
                        onUpdateSetting('reactorStyle', style.id);
                        onPulseOrb();
                      }}
                      className={`px-2 py-1.5 rounded border text-left transition-all cursor-pointer ${
                        style.id === 'neural' ? 'col-span-2' : ''
                      } ${
                        active
                          ? 'bg-red-600/35 border-red-400 text-white shadow-[0_0_10px_rgba(255,34,48,0.35)]'
                          : 'bg-black/45 border-red-500/20 text-[#bfb3b7] hover:text-white hover:border-red-400/50'
                      }`}
                    >
                      <div className="text-[11px] font-semibold leading-tight truncate">
                        {style.label}
                      </div>
                      <div className="text-[9.5px] text-[#8f8185] leading-tight truncate mt-0.5">
                        {style.note}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Color Theme Swatches */}
            <div className="space-y-1.5 pt-2 border-t border-red-500/15">
              <span className="block text-[10.5px] font-medium text-[#b5a7ab]">Color Theme</span>
              <div className="flex items-center gap-1.5">
                {REACTOR_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onUpdateSetting('reactorTheme', t.id)}
                    title={t.label}
                    className={`flex-1 py-1 rounded text-[10px] font-medium border transition-all cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                      settings.reactorTheme === t.id
                        ? 'border-white text-white bg-white/10 shadow-[0_0_8px_rgba(255,255,255,0.2)]'
                        : 'border-white/12 text-[#9b8d91] hover:text-white'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: t.swatch }}
                    />
                    <span className="hidden xl:inline truncate">{t.label.slice(0, 4)}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Coil / Dot Density */}
            <div className="space-y-1.5 pt-2 border-t border-red-500/15">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="font-medium text-[#b5a7ab]">
                  {settings.reactorStyle === 'neural' ? 'Dot Density' : 'Coil Segments'}
                </span>
                <span className="font-mono tabular-nums text-white">
                  {settings.reactorStyle === 'neural'
                    ? settings.reactorCoils <= 6
                      ? '200 dots'
                      : settings.reactorCoils <= 8
                      ? '282 dots'
                      : settings.reactorCoils <= 10
                      ? '382 dots'
                      : '496 dots'
                    : settings.reactorCoils}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {[6, 8, 10, 12].map((count) => {
                  const active = settings.reactorCoils === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => onUpdateSetting('reactorCoils', count)}
                      className={`py-1 rounded text-[11px] font-mono tabular-nums border transition-all cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-red-600/35 border-red-400 text-white'
                          : 'bg-black/45 border-red-500/20 text-[#a89ca0] hover:text-white'
                      }`}
                    >
                      {count}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Glow & Spin Sliders */}
            <div className="space-y-2.5 pt-2 border-t border-red-500/15">
              <div className="space-y-1">
                <div className="flex justify-between text-[10.5px]">
                  <span className="text-[#b5a7ab]">Glow intensity</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(settings.reactorGlow * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.6}
                  step={0.05}
                  value={settings.reactorGlow}
                  onChange={(e) => onUpdateSetting('reactorGlow', Number(e.target.value))}
                  aria-label="Glow intensity"
                  className="w-full jarvis-range"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[10.5px]">
                  <span className="text-[#b5a7ab]">Spin speed</span>
                  <span className="font-mono tabular-nums text-white">
                    {settings.reactorSpeed.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.05}
                  value={settings.reactorSpeed}
                  onChange={(e) => onUpdateSetting('reactorSpeed', Number(e.target.value))}
                  aria-label="Spin speed"
                  className="w-full jarvis-range"
                />
              </div>
            </div>

            {/* Live Action Buttons */}
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={onPulseOrb}
                className="py-1.5 px-2 rounded bg-red-600/25 hover:bg-red-600/45 border border-red-500/50 text-[11px] font-medium text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5 text-[#ff4c58]" />
                Pulse
              </button>
              <button
                type="button"
                onClick={onSpinOrb}
                className="py-1.5 px-2 rounded bg-white/[0.05] hover:bg-red-600/35 border border-red-500/35 text-[11px] font-medium text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCw className="w-3.5 h-3.5 text-[#ff4c58]" />
                Spin Boost
              </button>
            </div>

            {/* Toggles */}
            <div className="space-y-1.5 pt-2 border-t border-red-500/15 text-[11px]">
              <CompactToggle
                label="3D hand control"
                checked={handTrackingEnabled}
                onChange={() => onToggleHandTracking()}
              />
              <CompactToggle
                label="Ambient reactor hum"
                checked={settings.ambientHum}
                onChange={(v) => onUpdateSetting('ambientHum', v)}
              />
            </div>

            <p className="text-[10px] text-[#85787c] leading-snug">
              Drag directly across the orb to spin its gyroscopes, or tap to speak.
            </p>
          </div>
        )}

        {activeTab === 'voice' && (
          <div className="space-y-3 py-1">
            {/* Engine Switch */}
            <div className="grid grid-cols-3 gap-1 p-0.5 bg-black/60 border border-red-500/25 rounded">
              {(
                [
                  { id: 'studio', label: 'OG Studio' },
                  { id: 'fish', label: 'Fish Audio' },
                  { id: 'browser', label: 'Local OS' },
                ] as Array<{ id: VoiceEngine; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSetting('voiceEngine', opt.id)}
                  className={`py-1 px-1 text-[10.5px] font-medium rounded cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    settings.voiceEngine === opt.id
                      ? 'bg-red-600 text-white'
                      : 'text-[#a89ca0] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* OG Cinema DSP Sound Filter (works on both OG Studio & Fish Audio WAV output) */}
            {(settings.voiceEngine === 'studio' || settings.voiceEngine === 'fish') && (
              <div className="space-y-1">
                <span className="block text-[10.5px] font-medium text-[#b5a7ab]">
                  Helmet Acoustic DSP
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {VOICE_DSP_PRESETS.map((preset) => {
                    const active = settings.voiceDsp === preset.id && settings.vocalResonance;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          onUpdateSetting('vocalResonance', preset.id !== 'clean');
                          onUpdateSetting('voiceDsp', preset.id);
                        }}
                        className={`py-1 px-1.5 text-[10.5px] font-medium rounded border transition-all cursor-pointer whitespace-nowrap ${
                          active || (preset.id === 'clean' && !settings.vocalResonance)
                            ? 'bg-red-600/35 border-red-400 text-white shadow-[0_0_8px_rgba(255,34,48,0.35)]'
                            : 'bg-black/40 border-red-500/20 text-[#a89ca0] hover:text-white'
                        }`}
                        title={preset.note}
                      >
                        {preset.id === 'hud'
                          ? 'Mark HUD'
                          : preset.id === 'deep'
                          ? 'Deep Core'
                          : 'Clean'}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Studio Voice Profile */}
            {settings.voiceEngine === 'studio' && (
              <div className="space-y-1">
                <span className="block text-[10.5px] font-medium text-[#b5a7ab]">
                  British Voice Persona
                </span>
                <div className="divide-y divide-red-500/12 border-y border-red-500/20">
                  {STUDIO_VOICES.map((v) => {
                    const active = settings.studioVoice === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => onUpdateSetting('studioVoice', v.id)}
                        className="w-full py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer group"
                      >
                        <div className="min-w-0">
                          <div
                            className={`text-[11.5px] font-medium truncate ${
                              active ? 'text-white' : 'text-[#c2b5b9] group-hover:text-white'
                            }`}
                          >
                            {v.label}
                          </div>
                          <div className="text-[10px] text-[#7f7175] truncate">{v.character}</div>
                        </div>
                        <span
                          className={`text-[10px] font-mono shrink-0 ${
                            active ? 'text-[#ff4c58]' : 'text-transparent group-hover:text-white/30'
                          }`}
                        >
                          {active ? 'ON' : 'USE'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Fish Audio Custom Voice Panel (server-side FISH_AUDIO_API_KEY via Secrets) */}
            {settings.voiceEngine === 'fish' && (
              <div className="space-y-2.5">
                {!fishConfigured && (
                  <div className="p-2 rounded bg-red-950/40 border border-red-500/40 text-[10.5px] text-[#ecdde0] leading-snug">
                    Add <span className="font-mono text-white">FISH_AUDIO_API_KEY</span> in{' '}
                    <span className="text-white font-medium">Settings &gt; Secrets</span> (and
                    optional <span className="font-mono text-white">FISH_AUDIO_VOICE_ID</span>),
                    then reload. Until configured, J.A.R.V.I.S. automatically falls back to OG
                    Studio voice.
                  </div>
                )}

                {/* Model tier */}
                <div className="space-y-1">
                  <span className="block text-[10.5px] font-medium text-[#b5a7ab]">
                    Fish Audio Model
                  </span>
                  <div className="grid grid-cols-4 gap-1">
                    {FISH_MODELS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        title={m.note}
                        onClick={() => onUpdateSetting('fishModel', m.id)}
                        className={`py-1 px-1 text-[9.5px] font-medium rounded border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                          settings.fishModel === m.id
                            ? 'bg-red-600/35 border-red-400 text-white'
                            : 'bg-black/40 border-red-500/20 text-[#a89ca0] hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Public / Workspace Voice Reference ID */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <label htmlFor="fish-voice-ref-id" className="text-[#b5a7ab]">
                      Voice ID (optional)
                    </label>
                    {settings.fishVoiceId && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateSetting('fishVoiceId', '');
                          onUpdateSetting('fishVoiceLabel', '');
                        }}
                        className="text-[10px] text-[#9b8d91] hover:text-white cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    id="fish-voice-ref-id"
                    type="text"
                    value={settings.fishVoiceId}
                    onChange={(e) => {
                      onUpdateSetting('fishVoiceId', e.target.value.trim());
                      onUpdateSetting('fishVoiceLabel', '');
                    }}
                    placeholder="Paste Fish voice reference ID…"
                    maxLength={80}
                    className="w-full bg-black/75 border border-red-500/30 rounded px-2 py-1 text-[11px] font-mono text-white placeholder:text-[#6f6367]"
                  />
                  {settings.fishVoiceLabel && (
                    <p className="text-[10px] text-red-300 truncate">
                      Active: {settings.fishVoiceLabel}
                    </p>
                  )}
                </div>

                {/* Voice Catalog Search */}
                <div className="space-y-1.5 pt-1 border-t border-red-500/15">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-[#b5a7ab]">Browse Fish Voices</span>
                    <button
                      type="button"
                      disabled={!fishConfigured}
                      onClick={() => {
                        const next = !fishSelfOnly;
                        setFishSelfOnly(next);
                        void handleSearchFishVoices(next);
                      }}
                      className={`text-[10px] font-medium cursor-pointer disabled:opacity-40 ${
                        fishSelfOnly ? 'text-[#ff4c58]' : 'text-[#9b8d91] hover:text-white'
                      }`}
                    >
                      {fishSelfOnly ? 'My Voices: ON' : 'My Voices'}
                    </button>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSearchFishVoices();
                    }}
                    className="flex gap-1.5"
                  >
                    <input
                      type="text"
                      value={fishQuery}
                      onChange={(e) => setFishQuery(e.target.value)}
                      placeholder="Search (e.g. Jarvis, British)…"
                      disabled={!fishConfigured}
                      maxLength={80}
                      className="flex-1 min-w-0 bg-black/70 border border-red-500/30 rounded px-2 py-1 text-[11px] text-white placeholder:text-[#6f6367] disabled:opacity-40"
                    />
                    <button
                      type="submit"
                      disabled={!fishConfigured || fishSearching}
                      aria-label="Search Fish Audio voices"
                      className="px-2 py-1 bg-red-600/80 hover:bg-red-500 disabled:opacity-40 text-white rounded text-xs cursor-pointer shrink-0"
                    >
                      {fishSearching ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </form>
                  {fishSearchErr && (
                    <p className="text-[10px] text-red-300 leading-snug">{fishSearchErr}</p>
                  )}
                  {fishResults.length > 0 && (
                    <div className="max-h-36 overflow-y-auto jarvis-scroll divide-y divide-red-500/12 border-y border-red-500/20">
                      {fishResults.map((v) => {
                        const active = settings.fishVoiceId === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              onUpdateSetting('fishVoiceId', v.id);
                              onUpdateSetting('fishVoiceLabel', v.title);
                            }}
                            className="w-full py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer group"
                          >
                            <div className="min-w-0">
                              <div
                                className={`text-[11px] font-medium truncate ${
                                  active ? 'text-white' : 'text-[#c9bcc0] group-hover:text-white'
                                }`}
                              >
                                {v.title}
                              </div>
                              {(v.description || v.language) && (
                                <div className="text-[9.5px] text-[#7f7175] truncate">
                                  {v.language ? `${v.language.toUpperCase()} · ` : ''}
                                  {v.description || v.id}
                                </div>
                              )}
                            </div>
                            <span
                              className={`text-[9.5px] font-mono shrink-0 ${
                                active
                                  ? 'text-[#ff4c58]'
                                  : 'text-transparent group-hover:text-white/40'
                              }`}
                            >
                              {active ? 'ON' : 'USE'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {settings.voiceEngine === 'browser' && (
              <div className="space-y-1">
                <label
                  htmlFor="hud-browser-voice"
                  className="block text-[10.5px] text-[#b5a7ab]"
                >
                  Installed Voice (non-Google prioritized)
                </label>
                <select
                  id="hud-browser-voice"
                  value={settings.browserVoiceURI}
                  onChange={(e) => onUpdateSetting('browserVoiceURI', e.target.value)}
                  className="w-full bg-black/80 border border-red-500/30 rounded px-2 py-1.5 text-[11px] text-white"
                >
                  <option value="">Auto-select best native British</option>
                  {browserVoices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Cadence Slider */}
            <div className="space-y-1">
              <div className="flex justify-between text-[10.5px]">
                <span className="text-[#b5a7ab]">Cadence speed</span>
                <span className="font-mono tabular-nums text-white">
                  {settings.speechRate.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                min={0.82}
                max={1.2}
                step={0.02}
                value={settings.speechRate}
                onChange={(e) => onUpdateSetting('speechRate', Number(e.target.value))}
                className="w-full jarvis-range"
              />
            </div>

            {/* Reactor Theme Swatches */}
            <div className="space-y-1.5 pt-2 border-t border-red-500/15">
              <span className="block text-[10.5px] font-medium text-[#b5a7ab]">
                HUD & Arc Core Theme
              </span>
              <div className="flex items-center gap-1.5">
                {REACTOR_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onUpdateSetting('reactorTheme', t.id)}
                    title={t.label}
                    className={`flex-1 py-1 rounded text-[10px] font-medium border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                      settings.reactorTheme === t.id
                        ? 'border-white text-white bg-white/10'
                        : 'border-white/12 text-[#9b8d91] hover:text-white'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: t.swatch }}
                    />
                    <span className="hidden xl:inline truncate">{t.label.slice(0, 4)}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Compact Toggles */}
            <div className="space-y-1.5 pt-2 border-t border-red-500/15 text-[11px]">
              <CompactToggle
                label="Ambient reactor hum"
                checked={settings.ambientHum}
                onChange={(v) => onUpdateSetting('ambientHum', v)}
              />
              <CompactToggle
                label="HUD lock & wake chimes"
                checked={settings.soundChimes}
                onChange={(v) => onUpdateSetting('soundChimes', v)}
              />
              <CompactToggle
                label="Web search grounding"
                checked={settings.webSearchEnabled}
                onChange={(v) => onUpdateSetting('webSearchEnabled', v)}
              />
              <div className="flex items-center justify-between pt-1">
                <span className="text-[#c9bcc0]">Honorific</span>
                <select
                  value={settings.formOfAddress}
                  onChange={(e) =>
                    onUpdateSetting('formOfAddress', e.target.value as FormOfAddress)
                  }
                  className="bg-black/80 border border-red-500/30 rounded px-2 py-0.5 text-[11px] text-white"
                >
                  <option value="sir">Sir</option>
                  <option value="maam">Ma’am</option>
                  <option value="none">None</option>
                </select>
              </div>
            </div>

            {/* Custom Wake Words */}
            <div className="space-y-1.5 pt-2 border-t border-red-500/15">
              <span className="block text-[10.5px] text-[#b5a7ab]">Wake phrases</span>
              <div className="flex flex-wrap gap-1.5 text-[10.5px] font-mono text-white">
                {settings.customWakeWords.map((p) => (
                  <span
                    key={p}
                    className="inline-flex items-center gap-1 bg-red-950/40 border border-red-500/25 px-1.5 py-0.5 rounded"
                  >
                    “{p}”
                    {settings.customWakeWords.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSetting(
                            'customWakeWords',
                            settings.customWakeWords.filter((item) => item !== p)
                          )
                        }
                        aria-label={`Remove ${p}`}
                        className="text-[#8f8185] hover:text-red-300 cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <form onSubmit={handleAddWakeWord} className="flex gap-1.5">
                <input
                  type="text"
                  value={newWakeWord}
                  onChange={(e) => setNewWakeWord(e.target.value)}
                  placeholder="Add wake phrase…"
                  maxLength={28}
                  className="flex-1 min-w-0 bg-black/70 border border-red-500/30 rounded px-2 py-1 text-[11px] text-white placeholder:text-[#6f6367]"
                />
                <button
                  type="submit"
                  disabled={newWakeWord.trim().length < 2}
                  className="px-2 py-1 bg-white/[0.08] hover:bg-red-600/60 disabled:opacity-40 text-white rounded text-[11px] cursor-pointer"
                >
                  Add
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </HudPanel>
  );
}

function CompactToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-center justify-between gap-2 text-left text-[#c9bcc0] hover:text-white cursor-pointer py-0.5"
    >
      <span>{label}</span>
      <span
        className={`w-7 h-4 rounded-full border transition-colors relative shrink-0 ${
          checked ? 'bg-red-600 border-red-400' : 'bg-white/[0.08] border-white/15'
        }`}
      >
        <span
          className={`block w-2.5 h-2.5 rounded-full bg-white transition-transform mt-[2px] ${
            checked ? 'translate-x-[14px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
    </button>
  );
}
