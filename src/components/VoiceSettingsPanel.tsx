import { useState } from 'react';
import { Plus, Play, VolumeX, X } from 'lucide-react';
import {
  STUDIO_VOICES,
  type FormOfAddress,
  type JarvisSettings,
  type ListeningMode,
  type VoiceEngine,
} from '../types';

interface VoiceSettingsPanelProps {
  settings: JarvisSettings;
  browserVoices: SpeechSynthesisVoice[];
  isTestingVoice: boolean;
  onUpdate: <K extends keyof JarvisSettings>(key: K, value: JarvisSettings[K]) => void;
  onTestVoice: () => void;
}

const RECOGNITION_LANGS = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'en-AU', label: 'English (Australia)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'en-CA', label: 'English (Canada)' },
];

export function VoiceSettingsPanel({
  settings,
  browserVoices,
  isTestingVoice,
  onUpdate,
  onTestVoice,
}: VoiceSettingsPanelProps) {
  const [newPhrase, setNewPhrase] = useState('');

  const addWakeWord = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newPhrase.trim().toLowerCase();
    if (cleaned.length < 2) return;
    if (!settings.customWakeWords.includes(cleaned)) {
      onUpdate('customWakeWords', [...settings.customWakeWords, cleaned]);
    }
    setNewPhrase('');
  };

  const removeWakeWord = (phrase: string) => {
    if (settings.customWakeWords.length <= 1) return;
    onUpdate(
      'customWakeWords',
      settings.customWakeWords.filter((item) => item !== phrase)
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.07] shrink-0">
        <div>
          <h2 className="font-display text-sm font-semibold text-[#F4F2F2] tracking-wide">
            Voice & wake settings
          </h2>
          <p className="text-xs text-[#8E878A] mt-0.5">Gemini Flash · British synthesis</p>
        </div>

        <button
          type="button"
          onClick={onTestVoice}
          disabled={settings.muteOutput}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F4F2F2] bg-red-600/20 hover:bg-red-600/30 border border-red-500/35 disabled:opacity-40 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {settings.muteOutput ? (
            <VolumeX className="w-3.5 h-3.5" />
          ) : (
            <Play className="w-3.5 h-3.5" />
          )}
          {isTestingVoice ? 'Stop test' : 'Test voice'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto jarvis-scroll px-6 py-5 space-y-6 divide-y divide-white/[0.07]">
        {/* Voice Engine */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#D6D0D2]">Voice engine</span>
            <span className="text-xs text-[#7F787B]">
              {settings.voiceEngine === 'studio' ? 'Neural WAV' : 'Instant local'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 bg-white/[0.04] rounded-lg border border-white/[0.07]">
            {(
              [
                { id: 'studio', label: 'Studio British' },
                { id: 'browser', label: 'Browser voice' },
              ] as Array<{ id: VoiceEngine; label: string }>
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => onUpdate('voiceEngine', option.id)}
                className={`py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  settings.voiceEngine === option.id
                    ? 'bg-red-600 text-white'
                    : 'text-[#A69FA2] hover:text-white'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-[#7F787B] leading-relaxed">
            {settings.voiceEngine === 'studio'
              ? 'Uses Gemini TTS tuned for a composed upper-class British baritone. Automatically falls back to browser speech if unavailable.'
              : 'Uses your browser’s built-in Web Speech API with zero network delay for voice playback.'}
          </p>

          {settings.voiceEngine === 'studio' ? (
            <div className="pt-1 space-y-1.5">
              <label
                htmlFor="studio-voice"
                className="block text-xs font-medium text-[#A69FA2]"
              >
                Voice profile
              </label>
              <div id="studio-voice" className="divide-y divide-white/[0.06] border-y border-white/[0.07]">
                {STUDIO_VOICES.map((voice) => {
                  const active = settings.studioVoice === voice.id;
                  return (
                    <button
                      key={voice.id}
                      type="button"
                      onClick={() => onUpdate('studioVoice', voice.id)}
                      className="w-full py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer group"
                    >
                      <div className="min-w-0">
                        <div
                          className={`text-sm font-medium ${
                            active ? 'text-white' : 'text-[#C6BFC2] group-hover:text-white'
                          }`}
                        >
                          {voice.label}
                        </div>
                        <div className="text-xs text-[#7F787B] truncate">{voice.character}</div>
                      </div>
                      <span
                        className={`text-xs font-mono shrink-0 ${
                          active ? 'text-red-400' : 'text-transparent group-hover:text-white/30'
                        }`}
                      >
                        {active ? 'Active' : 'Select'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="pt-1 space-y-1.5">
              <label
                htmlFor="browser-voice-select"
                className="block text-xs font-medium text-[#A69FA2]"
              >
                Installed speech voice
              </label>
              <select
                id="browser-voice-select"
                value={settings.browserVoiceURI}
                onChange={(e) => onUpdate('browserVoiceURI', e.target.value)}
                className="w-full bg-[#121115] border border-white/[0.12] rounded-lg px-3 py-2 text-xs text-[#F4F2F2] focus:border-red-500"
              >
                <option value="">Auto-select best British voice</option>
                {browserVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>

        {/* Acoustics & Playback */}
        <section className="pt-6 space-y-4">
          <span className="block text-xs font-medium text-[#D6D0D2]">Vocal tuning</span>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="speech-rate" className="text-[#A69FA2]">
                Cadence speed
              </label>
              <span className="font-mono tabular-nums text-[#DED8DA]">
                {settings.speechRate.toFixed(2)}×
              </span>
            </div>
            <input
              id="speech-rate"
              type="range"
              min={0.8}
              max={1.25}
              step={0.02}
              value={settings.speechRate}
              onChange={(e) => onUpdate('speechRate', Number(e.target.value))}
              className="w-full jarvis-range"
            />
          </div>

          {settings.voiceEngine === 'browser' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="speech-pitch" className="text-[#A69FA2]">
                  Browser voice pitch
                </label>
                <span className="font-mono tabular-nums text-[#DED8DA]">
                  {settings.speechPitch.toFixed(2)}
                </span>
              </div>
              <input
                id="speech-pitch"
                type="range"
                min={0.65}
                max={1.15}
                step={0.02}
                value={settings.speechPitch}
                onChange={(e) => onUpdate('speechPitch', Number(e.target.value))}
                className="w-full jarvis-range"
              />
            </div>
          )}

          <div className="space-y-3 pt-1">
            <ToggleRow
              label="Vocal resonance filter"
              description="Adds subtle helmet-intercom clarity and warmth to studio audio."
              checked={settings.vocalResonance}
              onChange={(val) => onUpdate('vocalResonance', val)}
            />
            <ToggleRow
              label="Wake & standby chimes"
              description="Play crisp acoustic confirmation tones when triggered."
              checked={settings.soundChimes}
              onChange={(val) => onUpdate('soundChimes', val)}
            />
            <ToggleRow
              label="Mute spoken replies"
              description="Keep responses silent in the transcript only."
              checked={settings.muteOutput}
              onChange={(val) => onUpdate('muteOutput', val)}
            />
          </div>
        </section>

        {/* Listening & Wake Words */}
        <section className="pt-6 space-y-4">
          <span className="block text-xs font-medium text-[#D6D0D2]">Listening behavior</span>

          <div className="grid grid-cols-2 gap-1 p-1 bg-white/[0.04] rounded-lg border border-white/[0.07]">
            {(
              [
                { id: 'wake', label: 'Wake word' },
                { id: 'direct', label: 'Always direct' },
              ] as Array<{ id: ListeningMode; label: string }>
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => onUpdate('listeningMode', option.id)}
                className={`py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  settings.listeningMode === option.id
                    ? 'bg-red-600 text-white'
                    : 'text-[#A69FA2] hover:text-white'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <ToggleRow
            label="Follow-up window (8s)"
            description="Stay awake briefly after each reply so you can follow up naturally."
            checked={settings.followUpWindow}
            onChange={(val) => onUpdate('followUpWindow', val)}
          />

          <div className="space-y-2">
            <label htmlFor="wake-word-input" className="block text-xs text-[#A69FA2]">
              Active wake phrases
            </label>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#DED8DA]">
              {settings.customWakeWords.map((phrase) => (
                <span key={phrase} className="inline-flex items-center gap-1 font-mono">
                  <span>“{phrase}”</span>
                  {settings.customWakeWords.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeWakeWord(phrase)}
                      aria-label={`Remove wake phrase ${phrase}`}
                      className="text-[#7F787B] hover:text-red-400 transition-colors cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
            <form onSubmit={addWakeWord} className="flex items-center gap-2 pt-1">
              <input
                id="wake-word-input"
                type="text"
                value={newPhrase}
                onChange={(e) => setNewPhrase(e.target.value)}
                placeholder="Add phrase (e.g. yo jarvis)"
                maxLength={32}
                className="flex-1 min-w-0 bg-[#121115] border border-white/[0.12] rounded-lg px-3 py-1.5 text-xs text-[#F4F2F2] placeholder:text-[#6B6568] focus:border-red-500"
              />
              <button
                type="submit"
                disabled={newPhrase.trim().length < 2}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#F4F2F2] bg-white/[0.07] hover:bg-white/[0.12] disabled:opacity-40 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </form>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1.5">
              <label htmlFor="address-select" className="block text-xs text-[#A69FA2]">
                Form of address
              </label>
              <select
                id="address-select"
                value={settings.formOfAddress}
                onChange={(e) => onUpdate('formOfAddress', e.target.value as FormOfAddress)}
                className="w-full bg-[#121115] border border-white/[0.12] rounded-lg px-2.5 py-2 text-xs text-[#F4F2F2]"
              >
                <option value="sir">Sir</option>
                <option value="maam">Ma’am</option>
                <option value="none">None</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="lang-select" className="block text-xs text-[#A69FA2]">
                Accent recognition
              </label>
              <select
                id="lang-select"
                value={settings.recognitionLang}
                onChange={(e) => onUpdate('recognitionLang', e.target.value)}
                className="w-full bg-[#121115] border border-white/[0.12] rounded-lg px-2.5 py-2 text-xs text-[#F4F2F2]"
              >
                {RECOGNITION_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}

function ToggleRow({ label, description, checked, onChange }: ToggleRowProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-start justify-between gap-4 text-left cursor-pointer group"
    >
      <div className="min-w-0">
        <div className="text-xs font-medium text-[#E5DFE1] group-hover:text-white transition-colors">
          {label}
        </div>
        <div className="text-[11.5px] text-[#7F787B] leading-snug mt-0.5">{description}</div>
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
