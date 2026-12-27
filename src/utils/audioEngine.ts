import type { VoiceDspPreset } from '../types';

export interface AudioTelemetry {
  level: number;
  bins: Float32Array;
}

const BIN_COUNT = 64;

// Native OS British voices ranked first — generic "Google" TTS voices intentionally deprioritized
const PREFERRED_NATIVE_BRITISH_VOICES = [
  'daniel (enhanced)',
  'arthur (enhanced)',
  'oliver (enhanced)',
  'daniel',
  'arthur',
  'oliver',
  'microsoft ryan online (natural)',
  'microsoft thomas online',
  'microsoft george',
  'jamie',
  'malcolm',
  'serena',
  'martha',
];

export function rankBrowserVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const score = (voice: SpeechSynthesisVoice): number => {
    const name = voice.name.toLowerCase();
    const lang = voice.lang.toLowerCase();
    const isGoogle = name.includes('google');

    const preferredIdx = PREFERRED_NATIVE_BRITISH_VOICES.findIndex((p) => name.includes(p));
    if (preferredIdx !== -1 && !isGoogle) return 1000 - preferredIdx * 20;

    if (lang === 'en-gb') {
      if (isGoogle) return 240; // Avoid standard Google assistant voice unless nothing else exists
      if (name.includes('male') || name.includes('natural') || name.includes('enhanced')) {
        return 820;
      }
      return 710;
    }
    if (lang.startsWith('en-au') || lang.startsWith('en-ie')) return isGoogle ? 180 : 460;
    if (lang.startsWith('en')) return isGoogle ? 100 : 280;
    return 0;
  };

  return [...voices].sort((a, b) => {
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name);
  });
}

export function pickBestJarvisBrowserVoice(
  voices: SpeechSynthesisVoice[],
  preferredURI?: string
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  if (preferredURI) {
    const exact = voices.find((v) => v.voiceURI === preferredURI);
    if (exact) return exact;
  }
  const ranked = rankBrowserVoices(voices);
  return ranked[0] ?? null;
}

class JarvisAudioEngine {
  private ctx: AudioContext | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeHtmlAudio: HTMLAudioElement | null = null;
  private activeHtmlAudioUrl: string | null = null;
  private activeAbortController: AbortController | null = null;
  private freqBuffer = new Uint8Array(128);
  private bins = new Float32Array(BIN_COUNT);
  private syntheticSpeechActive = false;
  private syntheticStartTime = 0;
  private listeningPulseUntil = 0;
  private humOsc1: OscillatorNode | null = null;
  private humOsc2: OscillatorNode | null = null;
  private humGain: GainNode | null = null;
  private alarmIntervalId: number | null = null;

  pulseListeningActivity(durationMs = 950): void {
    this.listeningPulseUntil = Math.max(this.listeningPulseUntil, performance.now() + durationMs);
  }

  setAmbientHum(enabled: boolean): void {
    if (!enabled) {
      if (this.humGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.humGain.gain.cancelScheduledValues(now);
        this.humGain.gain.setTargetAtTime(0.0001, now, 0.14);
      }
      const o1 = this.humOsc1;
      const o2 = this.humOsc2;
      this.humOsc1 = null;
      this.humOsc2 = null;
      this.humGain = null;
      window.setTimeout(() => {
        try { o1?.stop(); o1?.disconnect(); } catch { /* ignore */ }
        try { o2?.stop(); o2?.disconnect(); } catch { /* ignore */ }
      }, 500);
      return;
    }
    if (this.humOsc1) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 185;
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.028, ctx.currentTime + 0.9);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.value = 58;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 116.4; // subtle warm beat frequency

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.28;

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc1.start();
    osc2.start();
    this.humOsc1 = osc1;
    this.humOsc2 = osc2;
    this.humGain = gain;
  }

  playAlarmBurst(): void {
    this.playTone(659.25, 659.25, 0.14, 0.08, 0, 'sine');
    this.playTone(880, 880, 0.14, 0.08, 0.16, 'sine');
    this.playTone(1046.5, 1046.5, 0.24, 0.075, 0.32, 'triangle');
  }

  startAlarmLoop(): void {
    if (this.alarmIntervalId !== null) return;
    this.playAlarmBurst();
    this.alarmIntervalId = window.setInterval(() => {
      this.playAlarmBurst();
    }, 2400);
  }

  stopAlarmLoop(): void {
    if (this.alarmIntervalId !== null) {
      window.clearInterval(this.alarmIntervalId);
      this.alarmIntervalId = null;
    }
  }

  ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  async startMicMonitor(): Promise<boolean> {
    if (this.micStream) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    try {
      const ctx = this.ensureContext();
      if (!ctx) return false;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);

      this.micStream = stream;
      this.micSource = source;
      this.micAnalyser = analyser;
      return true;
    } catch {
      return false;
    }
  }

  stopMicMonitor(): void {
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // ignore
      }
      this.micSource = null;
    }
    if (this.micAnalyser) {
      try {
        this.micAnalyser.disconnect();
      } catch {
        // ignore
      }
      this.micAnalyser = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
  }

  stopSpeech(): void {
    this.syntheticSpeechActive = false;
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // ignore
      }
      this.activeSource = null;
    }
    if (this.activeHtmlAudio) {
      try {
        this.activeHtmlAudio.onended = null;
        this.activeHtmlAudio.onerror = null;
        this.activeHtmlAudio.pause();
        this.activeHtmlAudio.src = '';
      } catch {
        // ignore
      }
      this.activeHtmlAudio = null;
    }
    if (this.activeHtmlAudioUrl) {
      try {
        URL.revokeObjectURL(this.activeHtmlAudioUrl);
      } catch {
        // ignore
      }
      this.activeHtmlAudioUrl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number,
    delay = 0,
    type: OscillatorType = 'sine'
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playPowerUp(enabled: boolean): void {
    if (!enabled) return;
    this.playTone(110, 220, 0.28, 0.05, 0, 'sine');
    this.playTone(330, 523.25, 0.24, 0.035, 0.08, 'triangle');
    this.playTone(659.25, 659.25, 0.22, 0.028, 0.16, 'sine');
  }

  playWakeChime(enabled: boolean): void {
    if (!enabled) return;
    // Crisp, subtle two-note precision lock chime
    this.playTone(440, 587.33, 0.13, 0.055, 0, 'sine');
    this.playTone(880, 880, 0.2, 0.038, 0.075, 'sine');
    this.playTone(1760, 1320, 0.12, 0.012, 0.08, 'triangle');
  }

  playCommandSent(enabled: boolean): void {
    if (!enabled) return;
    this.playTone(520, 390, 0.12, 0.03, 0, 'sine');
  }

  playStandby(enabled: boolean): void {
    if (!enabled) return;
    this.playTone(380, 190, 0.2, 0.03, 0, 'sine');
  }

  private playViaHtmlAudioElement(blob: Blob, rate: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.playbackRate = Math.min(1.4, Math.max(0.75, rate));
      audio.volume = 1;
      this.activeHtmlAudio = audio;
      this.activeHtmlAudioUrl = url;
      this.syntheticSpeechActive = true;
      this.syntheticStartTime = performance.now();

      let settled = false;
      const safetyTimer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve();
        }
      }, 45000);

      const cleanup = () => {
        window.clearTimeout(safetyTimer);
        this.syntheticSpeechActive = false;
        if (this.activeHtmlAudio === audio) this.activeHtmlAudio = null;
        if (this.activeHtmlAudioUrl === url) {
          URL.revokeObjectURL(url);
          this.activeHtmlAudioUrl = null;
        }
      };

      audio.onended = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      audio.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('HTML audio playback failed.'));
      };

      audio.play().catch((err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      });
    });
  }

  async playAudioBufferFromBlob(
    blob: Blob,
    options: { rate: number; vocalResonance: boolean; dsp?: VoiceDspPreset }
  ): Promise<void> {
    this.stopSpeech();
    const dsp: VoiceDspPreset = options.vocalResonance ? (options.dsp ?? 'hud') : 'clean';
    const rateMultiplier = dsp === 'deep' ? 0.92 : dsp === 'hud' ? 0.97 : 1.0;
    const effectiveRate = Math.min(1.35, Math.max(0.78, options.rate * rateMultiplier));

    const ctx = this.ensureContext();
    if (!ctx) {
      return this.playViaHtmlAudioElement(blob, effectiveRate);
    }

    if (ctx.state === 'suspended') {
      try {
        await Promise.race([
          ctx.resume(),
          new Promise<void>((res) => window.setTimeout(res, 550)),
        ]);
      } catch {
        // Fallback to HTMLAudio below
      }
    }

    // Critical: never call source.start(0) on a still-suspended AudioContext or onended never fires!
    if (ctx.state !== 'running') {
      return this.playViaHtmlAudioElement(blob, effectiveRate);
    }

    let audioBuffer: AudioBuffer;
    try {
      const arrayBuffer = await blob.arrayBuffer();
      audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    } catch {
      // Never drop a real Gemini Studio WAV to browser voice just because decodeAudioData failed
      return this.playViaHtmlAudioElement(blob, effectiveRate);
    }

    return new Promise<void>((resolve) => {
      let settled = false;
      const expectedMs = Math.max(
        1800,
        Math.ceil((audioBuffer.duration / Math.max(0.5, effectiveRate)) * 1000) + 2600
      );
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        resolve();
      };
      const safetyTimer = window.setTimeout(() => {
        if (this.activeSource === source) {
          try {
            source.onended = null;
            source.stop();
          } catch {
            // ignore
          }
          this.activeSource = null;
        }
        finish();
      }, expectedMs);
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.playbackRate.value = effectiveRate;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      this.outputAnalyser = analyser;

      // Broadcast dynamics compressor for dense cinematic clarity
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 14;
      comp.ratio.value = 3.2;
      comp.attack.value = 0.008;
      comp.release.value = 0.16;

      // Sub-rumble trim
      const highPass = ctx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = dsp === 'deep' ? 68 : 82;

      // Baritone chest warmth
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.value = dsp === 'deep' ? 140 : 155;
      lowShelf.gain.value = dsp === 'deep' ? 4.8 : dsp === 'hud' ? 3.2 : 1.4;

      // Carve out boxy "phone assistant" midrange
      const boxCut = ctx.createBiquadFilter();
      boxCut.type = 'peaking';
      boxCut.frequency.value = 520;
      boxCut.Q.value = 1.2;
      boxCut.gain.value = dsp === 'clean' ? -0.8 : -2.6;

      // Crisp British consonant diction
      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = dsp === 'deep' ? 2900 : 3100;
      presence.Q.value = 1.1;
      presence.gain.value = dsp === 'clean' ? 1.8 : 3.3;

      // Holographic upper-air sheen
      const air = ctx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 7200;
      air.gain.value = dsp === 'clean' ? 0.9 : 1.9;

      source.connect(highPass);
      highPass.connect(lowShelf);
      lowShelf.connect(boxCut);
      boxCut.connect(presence);
      presence.connect(air);

      if (dsp === 'hud' || dsp === 'deep') {
        // Signature OG J.A.R.V.I.S. dual-tap micro-metallic helmet chamber
        const dryGain = ctx.createGain();
        dryGain.gain.value = 0.92;

        const tap1 = ctx.createDelay(0.08);
        tap1.delayTime.value = 0.011;
        const tap2 = ctx.createDelay(0.08);
        tap2.delayTime.value = 0.023;

        const chamberFilter = ctx.createBiquadFilter();
        chamberFilter.type = 'bandpass';
        chamberFilter.frequency.value = dsp === 'deep' ? 1650 : 1950;
        chamberFilter.Q.value = 0.9;

        const wetGain = ctx.createGain();
        wetGain.gain.value = dsp === 'deep' ? 0.16 : 0.13;

        const master = ctx.createGain();
        master.gain.value = 1.12;

        air.connect(dryGain);
        dryGain.connect(master);

        air.connect(tap1);
        air.connect(tap2);
        tap1.connect(chamberFilter);
        tap2.connect(chamberFilter);
        chamberFilter.connect(wetGain);
        wetGain.connect(master);

        master.connect(comp);
      } else {
        air.connect(comp);
      }

      comp.connect(analyser);
      analyser.connect(ctx.destination);

      this.activeSource = source;
      source.onended = () => {
        if (this.activeSource === source) {
          this.activeSource = null;
        }
        finish();
      };
      try {
        source.start(0);
      } catch {
        if (this.activeSource === source) {
          this.activeSource = null;
        }
        finish();
      }
    });
  }

  async synthesizeStudioAudio(
    text: string,
    voiceName: string
  ): Promise<{ blob: Blob; url: string }> {
    return this.requestServerSpeech({ text, engine: 'studio', voiceName });
  }

  async synthesizeFishAudio(
    text: string,
    options: { referenceId?: string; model?: string }
  ): Promise<{ blob: Blob; url: string }> {
    return this.requestServerSpeech({
      text,
      engine: 'fish',
      fishVoiceId: options.referenceId?.trim() || undefined,
      fishModel: options.model || 's3-pro',
    });
  }

  private async requestServerSpeech(
    payload: Record<string, unknown>
  ): Promise<{ blob: Blob; url: string }> {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
    }
    const controller = new AbortController();
    this.activeAbortController = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 24000);

    try {
      const response = await fetch('/api/jarvis/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        let msg = `Voice synthesis failed (${response.status}).`;
        try {
          const data = (await response.json()) as { error?: string };
          if (data.error) msg = data.error;
        } catch {
          // ignore parse error
        }
        throw new Error(msg);
      }

      const blob = await response.blob();
      if (blob.size < 64) {
        throw new Error('Voice synthesis returned empty audio.');
      }
      const url = URL.createObjectURL(blob);
      return { blob, url };
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  speakWithBrowserVoice(
    text: string,
    options: { preferredURI?: string; rate: number; pitch: number }
  ): Promise<void> {
    this.stopSpeech();

    return new Promise<void>((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve();
        return;
      }

      const synth = window.speechSynthesis;
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = synth.getVoices();
      const chosen = pickBestJarvisBrowserVoice(voices, options.preferredURI);
      if (chosen) {
        utterance.voice = chosen;
        utterance.lang = chosen.lang;
      } else {
        utterance.lang = 'en-GB';
      }
      utterance.rate = Math.min(1.5, Math.max(0.65, options.rate));
      utterance.pitch = Math.min(1.4, Math.max(0.55, options.pitch));
      utterance.volume = 1;

      this.syntheticSpeechActive = true;
      this.syntheticStartTime = performance.now();

      let settled = false;
      const estimatedMs = Math.max(5000, Math.min(45000, text.length * 95 + 3500));
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        this.syntheticSpeechActive = false;
        resolve();
      };
      const safetyTimer = window.setTimeout(() => {
        try {
          synth.cancel();
        } catch {
          // ignore
        }
        finish();
      }, estimatedMs);

      utterance.onend = finish;
      utterance.onerror = finish;

      try {
        synth.speak(utterance);
      } catch {
        finish();
      }
    });
  }

  sampleTelemetry(mode: 'speaking' | 'listening' | 'idle'): AudioTelemetry {
    if (mode === 'speaking') {
      if (this.activeSource && this.outputAnalyser) {
        if (this.freqBuffer.length !== this.outputAnalyser.frequencyBinCount) {
          this.freqBuffer = new Uint8Array(this.outputAnalyser.frequencyBinCount);
        }
        this.outputAnalyser.getByteFrequencyData(this.freqBuffer);
        let sum = 0;
        const usable = Math.min(this.freqBuffer.length, 76);
        for (let i = 0; i < BIN_COUNT; i++) {
          const idx = Math.floor((i / BIN_COUNT) * usable);
          const v = this.freqBuffer[idx] / 255;
          this.bins[i] = this.bins[i] * 0.35 + v * 0.65;
          sum += this.bins[i];
        }
        const level = Math.min(1, (sum / BIN_COUNT) * 1.9);
        return { level, bins: this.bins };
      }

      if (this.syntheticSpeechActive) {
        const t = (performance.now() - this.syntheticStartTime) * 0.001;
        // Organic cadence modulation mimicking natural spoken syllables
        const cadence =
          Math.max(
            0,
            Math.sin(t * 7.4) * 0.45 +
              Math.sin(t * 13.1 + 1.2) * 0.3 +
              Math.sin(t * 3.2 + 0.5) * 0.25
          ) *
          (0.65 + 0.35 * Math.sin(t * 1.9));
        let sum = 0;
        for (let i = 0; i < BIN_COUNT; i++) {
          const phase = (i / BIN_COUNT) * Math.PI * 2;
          const harmonic =
            Math.abs(Math.sin(phase * 3 + t * 9.5)) * 0.55 +
            Math.abs(Math.cos(phase * 5 - t * 6.2)) * 0.45;
          const target = Math.min(1, cadence * harmonic * 1.15 + 0.06);
          this.bins[i] = this.bins[i] * 0.45 + target * 0.55;
          sum += this.bins[i];
        }
        return { level: Math.min(1, (sum / BIN_COUNT) * 1.45), bins: this.bins };
      }
    }

    if (mode === 'listening') {
      if (this.micAnalyser) {
        if (this.freqBuffer.length !== this.micAnalyser.frequencyBinCount) {
          this.freqBuffer = new Uint8Array(this.micAnalyser.frequencyBinCount);
        }
        this.micAnalyser.getByteFrequencyData(this.freqBuffer);
        let sum = 0;
        const usable = Math.min(this.freqBuffer.length, 64);
        for (let i = 0; i < BIN_COUNT; i++) {
          const idx = Math.floor((i / BIN_COUNT) * usable);
          const v = Math.max(0, (this.freqBuffer[idx] - 12) / 220);
          this.bins[i] = this.bins[i] * 0.5 + v * 0.5;
          sum += this.bins[i];
        }
        const level = Math.min(1, (sum / BIN_COUNT) * 2.2);
        return { level, bins: this.bins };
      }

      // Gentle voice-reactive synthetic pulse when SpeechRecognition owns the mic exclusively
      const now = performance.now();
      const t = now * 0.001;
      const activeSpeech = now < this.listeningPulseUntil;
      let sum = 0;
      for (let i = 0; i < BIN_COUNT; i++) {
        const phase = (i / BIN_COUNT) * Math.PI * 2;
        const base = activeSpeech
          ? 0.22 + 0.34 * Math.abs(Math.sin(phase * 4 + t * 8.5)) * (0.6 + 0.4 * Math.sin(t * 11))
          : 0.05 + 0.045 * Math.abs(Math.sin(phase * 2 + t * 2.1));
        this.bins[i] = this.bins[i] * 0.65 + base * 0.35;
        sum += this.bins[i];
      }
      return { level: Math.min(1, (sum / BIN_COUNT) * (activeSpeech ? 1.5 : 1.0)), bins: this.bins };
    }

    // Smooth decay back to zero when idle
    let sum = 0;
    for (let i = 0; i < BIN_COUNT; i++) {
      this.bins[i] *= 0.86;
      sum += this.bins[i];
    }
    return { level: sum / BIN_COUNT, bins: this.bins };
  }
}

export const audioEngine = new JarvisAudioEngine();
