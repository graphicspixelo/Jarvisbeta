import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type, type Content, type Part } from '@google/genai';
import {
  JARVIS_FUNCTION_DECLARATIONS,
  convertPhysicalUnits,
  evaluateMathExpression,
  fetchLiveWeather,
  resolveWorldTime,
  runRandomUtility,
  type CalculationResult,
  type WeatherResult,
} from './serverTools.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const CHAT_MODEL = 'gemini-3.1-flash-lite';
const CHAT_FALLBACK_MODEL = 'gemini-4-hydrogen';
const TTS_PRIMARY_MODEL = 'gemini-3.8-flash-tts';
const TTS_FALLBACK_MODEL = 'gemini-3.8-flash-lite-tts';
const ALLOWED_VOICES = new Set(['Charon', 'Fenrir', 'Puck', 'Kore', 'Zephyr']);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_THEMES = new Set(['crimson', 'overdrive', 'gold', 'cobalt', 'stealth']);
const FISH_AUDIO_TTS_URL = 'https://api.fish.audio/v1/tts';
const FISH_AUDIO_MODELS_URL = 'https://api.fish.audio/model';
const ALLOWED_FISH_MODELS = new Set(['s3-pro', 's3-pro-free', 's2.1-pro', 's2-pro']);
const FISH_VOICE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_TTS_AUDIO_BYTES = 15 * 1024 * 1024;

function sanitizeFishVoiceId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return FISH_VOICE_ID_PATTERN.test(trimmed) ? trimmed : '';
}

// Avoid paying a slow 429 round-trip on every message when googleSearch quota is exhausted
let searchQuotaBlockedUntil = 0;
const SEARCH_COOLDOWN_MS = 10 * 60 * 1000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta client required for speechMetadata and speechConfig in @google/genai >= 3.x
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

interface ClientAction {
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

interface GroundingSource {
  title: string;
  uri: string;
}

interface ApiErrorShape {
  status?: number;
  code?: number;
  message?: string;
}

function getErrorStatus(err: unknown): number {
  const e = err as ApiErrorShape | undefined;
  const code = Number(e?.status ?? e?.code);
  if (Number.isInteger(code) && code >= 400 && code < 600) {
    return code;
  }
  const msg = String(e?.message || '');
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('401') || msg.includes('API_KEY_INVALID')) return 401;
  if (msg.includes('404') || msg.includes('NOT_FOUND')) return 404;
  return 500;
}

function formatErrorMessage(err: unknown, status: number): string {
  const raw = err instanceof Error ? err.message : 'Unexpected server error.';
  if (!process.env.GEMINI_API_KEY) {
    return 'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets.';
  }
  if (status === 401 || status === 403 || raw.includes('API_KEY_INVALID')) {
    return 'Gemini API authentication failed. Please verify your API key in Settings > Secrets.';
  }
  if (status === 429) {
    return 'Gemini API rate limit reached. Please wait a moment or check your quota in Settings > Secrets.';
  }
  if (status === 404) {
    return `Requested Gemini model was not found (${raw}).`;
  }
  return raw;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const status = getErrorStatus(err);
      const retryable = status === 500 || status === 502 || status === 503 || status === 504;
      if (!retryable || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 350 * 2 ** attempt));
    }
  }
  throw lastError;
}

function sanitizeForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function formatDurationHuman(totalSeconds: number): string {
  const s = Math.max(1, Math.round(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const parts: string[] = [];
  if (hrs > 0) parts.push(`${hrs} ${hrs === 1 ? 'hour' : 'hours'}`);
  if (mins > 0) parts.push(`${mins} ${mins === 1 ? 'minute' : 'minutes'}`);
  if (secs > 0) parts.push(`${secs} ${secs === 1 ? 'second' : 'seconds'}`);
  return parts.join(', ');
}

const FRONTIER_AI_KNOWLEDGE = [
  'Frontier AI Systems Knowledge (Grok, Claude & ChatGPT): You possess deep, practical mastery of the major modern AI ecosystems and can compare them accurately, recommend the right model for any task, explain their architectures and APIs, and synthesize their reasoning styles on demand:',
  '• Grok (by xAI, founded by Elon Musk): Trained on the Colossus GPU supercluster. Lineage includes Grok-1 (open-weight 314B MoE), Grok-1.5 / 1.5V, Grok-2, Grok-3 (featuring Think reasoning, Big Brain high-compute mode, and DeepSearch web+X research), and Grok-4 frontier reasoning and coding variants. Notable capabilities: real-time native integration with X (Twitter) posts, trends, and breaking news sentiment; Aurora photorealistic image generation; Grok Voice Mode; and an OpenAI-compatible xAI API. Reasoning style: direct, candid, first-principles physics-minded, skeptical of conventional wisdom, and fast on real-time events.',
  '• Claude (by Anthropic, founded by Dario and Daniela Amodei): Built around Constitutional AI, mechanistic interpretability, and alignment safety. Lineage spans Claude 3 (Haiku, Sonnet, Opus), Claude 3.5 Sonnet and Haiku (introducing Artifacts live previews and Computer Use), Claude 3.7 Sonnet (hybrid extended thinking), and the Claude 4 / 4.5 Sonnet, Opus, and Haiku generations. Notable capabilities: large 200K+ (up to 1M on supported tiers) context windows, Claude Code agentic CLI for repository-scale software engineering, MCP (Model Context Protocol — Anthropic’s open standard for connecting models to tools and data), Projects, prompt caching, and structured reasoning. Reasoning style: nuanced, articulate, carefully calibrated, low-sycophancy, strong on clean prose, long-document synthesis, architecture, and complex coding.',
  '• ChatGPT (by OpenAI): Broadest consumer and developer AI ecosystem. Lineage covers GPT-3.5, GPT-4, GPT-4o (native omni-modal text/vision/audio with Advanced Voice Mode and native image generation), GPT-4.5, the reinforcement-learning reasoning series (o1, o3, o3-mini, o4-mini with test-time thinking compute), and GPT-5 unified routing. Notable capabilities: Deep Research multi-step web reports, Canvas collaborative writing and code editor, Custom GPTs, Code Interpreter (Python sandbox), Memory, built-in Search, Operator / agentic web browsing, Codex software agent, Sora video generation, and APIs (Responses API, Realtime API, Structured Outputs). Reasoning style: versatile, pragmatic, structured, fast all-rounder across multimodal tasks, brainstorming, coding, and math.',
  '• Multi-AI Synthesis: When a user asks you to combine perspectives, compare Grok vs Claude vs ChatGPT, or think like one of them, draw directly on these traits while staying composed and articulate as J.A.R.V.I.S. Always be honest if asked for a live minute-by-minute stock price, benchmark posted today, or unverified rumor when live web search is disabled.',
].join('\n');

const LENS_INSTRUCTIONS: Record<string, string> = {
  unified:
    'Active Reasoning Lens — Unified Fusion (Grok + Claude + ChatGPT): Combine Grok’s sharp first-principles directness, Claude’s careful nuance and edge-case rigor, and ChatGPT’s clear practical actionability in your signature poised British J.A.R.V.I.S. voice.',
  grok:
    'Active Reasoning Lens — Grok Style: Be extra direct, candid, witty, first-principles driven, and unafraid to challenge weak assumptions while staying articulate and helpful as J.A.R.V.I.S.',
  claude:
    'Active Reasoning Lens — Claude Style: Emphasize deep structured reasoning, precision, subtle trade-offs, clean elegance, and thoughtful edge-case analysis while keeping spoken prose crisp as J.A.R.V.I.S.',
  chatgpt:
    'Active Reasoning Lens — ChatGPT Style: Emphasize clear, versatile, step-by-step practical guidance, helpful framing, and concrete actionable takeaways in J.A.R.V.I.S.’s voice.',
};

function buildSystemInstruction(
  clientTime?: string,
  timezone?: string,
  address?: string,
  contextSummary?: string,
  reasoningLens?: string
): string {
  const safeAddress =
    address === 'maam' ? "ma'am" : address === 'none' ? '' : 'sir';

  const addressGuidance = safeAddress
    ? `Address the user politely as "${safeAddress}" naturally and sparingly (never force it into every sentence).`
    : 'Address the user politely and directly without using honorifics like sir or ma’am.';

  const timeContext = clientTime
    ? `Current local date and time for the user: ${clientTime}${timezone ? ` (${timezone})` : ''}.`
    : '';

  const lensLine =
    LENS_INSTRUCTIONS[String(reasoningLens || 'unified').toLowerCase()] ??
    LENS_INSTRUCTIONS.unified;

  return [
    'You are J.A.R.V.I.S. (Just A Rather Very Intelligent System), a highly capable, poised voice assistant inspired by Iron Man’s refined British butler AI.',
    'Tone: calm, articulate, composed, subtly warm, and laced with crisp, dry British wit when appropriate. Never sound frantic, cheesy, robotic, or subservient.',
    addressGuidance,
    lensLine,
    FRONTIER_AI_KNOWLEDGE,
    'Active Facilities & Tools: You genuinely have tools to set/pause/resume/cancel countdown timers, set/cancel alarms, control the precision stopwatch, add/complete/remove reminders and tasks, record quick notes, fetch live weather via Open-Meteo, search the live web via Google Search for current news/facts/sports/prices, run exact math calculations, convert physical units, check world clocks, roll dice or flip coins, open the visual camera scanner, enable or disable webcam holographic hand gesture tracking (so the user can move, tilt, pinch-drag, zoom, and spin the Arc Reactor or 3D dotted Neural Orb with their hand), copy text, toggle the Arc Reactor ambient hum, switch color themes (crimson, overdrive, gold, cobalt, stealth), and open UI panels.',
    'Use your tools proactively whenever a user requests an action or asks for live information, exact math, unit conversions, weather, or world time. For "House Party protocol" or dramatic Stark modes, switch reactorTheme to "overdrive" and respond with understated wit. For "focus mode" or "Pomodoro", you may set a 25-minute timer and enable ambientHum if helpful.',
    'Spoken Output Rules: Your responses are spoken aloud immediately. Write strictly in clean, fluid spoken prose — never use markdown, asterisks, bullet lists, numbered lists, emojis, headers, raw URLs, or code fences.',
    'Brevity: Keep standard replies concise and sharp (1 to 4 sentences). Only expand into a fuller paragraph if the user explicitly asks for an in-depth comparison, explanation, briefing, or step-by-step walkthrough.',
    'Accuracy: Only report real device metrics (battery, network, CPU cores, memory, timers, tasks) provided in the live workspace state below. Never fabricate telemetry you do not have.',
    timeContext,
    contextSummary ? `Live Workspace State:\n${contextSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function summarizeClientContext(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const ctx = raw as Record<string, unknown>;
  const lines: string[] = [];

  if (typeof ctx.reactorTheme === 'string') {
    lines.push(`- Arc Reactor theme: ${ctx.reactorTheme}, ambient hum: ${ctx.ambientHum ? 'on' : 'off'}`);
  }

  if (Array.isArray(ctx.timers)) {
    const timers = ctx.timers.slice(0, 12);
    if (timers.length === 0) {
      lines.push('- Active timers: none');
    } else {
      const desc = timers
        .map((t) => {
          const item = t as Record<string, unknown>;
          return `${String(item.label || 'Timer')} (${String(item.remainingFormatted || '')}, ${String(item.status || '')})`;
        })
        .join('; ');
      lines.push(`- Active timers: ${desc}`);
    }
  }

  if (Array.isArray(ctx.alarms)) {
    const alarms = ctx.alarms.slice(0, 12);
    if (alarms.length === 0) {
      lines.push('- Alarms: none');
    } else {
      const desc = alarms
        .map((a) => {
          const item = a as Record<string, unknown>;
          return `${String(item.time24 || '')} "${String(item.label || 'Alarm')}" (${item.enabled ? 'enabled' : 'off'})`;
        })
        .join('; ');
      lines.push(`- Alarms: ${desc}`);
    }
  }

  if (ctx.stopwatch && typeof ctx.stopwatch === 'object') {
    const sw = ctx.stopwatch as Record<string, unknown>;
    if (sw.running || Number(sw.elapsedMs) > 0) {
      lines.push(
        `- Stopwatch: ${String(sw.formatted || '00:00.00')} (${sw.running ? 'running' : 'paused'}, ${Number(sw.lapCount || 0)} laps)`
      );
    }
  }

  if (Array.isArray(ctx.tasks)) {
    const pending = ctx.tasks
      .filter((t) => t && typeof t === 'object' && !(t as Record<string, unknown>).done)
      .slice(0, 15)
      .map((t) => String((t as Record<string, unknown>).text || ''));
    lines.push(
      pending.length > 0
        ? `- Pending tasks/reminders (${pending.length}): ${pending.join('; ')}`
        : '- Pending tasks/reminders: none'
    );
  }

  if (Array.isArray(ctx.notes) && ctx.notes.length > 0) {
    const recent = ctx.notes
      .slice(0, 5)
      .map((n) => {
        const item = n as Record<string, unknown>;
        return `${String(item.title || 'Note')}: ${String(item.content || '').slice(0, 100)}`;
      })
      .join(' | ');
    lines.push(`- Recent notes (${ctx.notes.length} total): ${recent}`);
  }

  if (ctx.lastWeather && typeof ctx.lastWeather === 'object') {
    const w = ctx.lastWeather as Record<string, unknown>;
    lines.push(
      `- Last checked weather: ${String(w.location || '')} ${String(w.temperatureC ?? '')}°C (${String(w.condition || '')})`
    );
  }

  if (ctx.device && typeof ctx.device === 'object') {
    const d = ctx.device as Record<string, unknown>;
    const bits: string[] = [];
    if (typeof d.online === 'boolean') bits.push(`network=${d.online ? 'online' : 'offline'}`);
    if (typeof d.connectionType === 'string' && d.connectionType) bits.push(`link=${d.connectionType}`);
    if (typeof d.batteryPercent === 'number') {
      bits.push(`battery=${d.batteryPercent}%${d.batteryCharging ? ' (charging)' : ''}`);
    }
    if (typeof d.cpuCores === 'number') bits.push(`cpuCores=${d.cpuCores}`);
    if (typeof d.memoryGb === 'number') bits.push(`deviceMemory=${d.memoryGb}GB`);
    if (typeof d.screen === 'string' && d.screen) bits.push(`display=${d.screen}`);
    if (bits.length > 0) {
      lines.push(`- Real browser device diagnostics: ${bits.join(', ')}`);
    }
  }

  return lines.join('\n').slice(0, 2600);
}

function extractGroundingSources(response: unknown): GroundingSource[] {
  const resp = response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
        }>;
      };
    }>;
  };
  const chunks = resp.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const out: GroundingSource[] = [];
  for (const ch of chunks) {
    const uri = ch.web?.uri?.trim();
    if (!uri || !/^https?:\/\//i.test(uri) || seen.has(uri)) continue;
    seen.add(uri);
    let title = ch.web?.title?.trim() || '';
    if (!title) {
      try {
        title = new URL(uri).hostname.replace(/^www\./, '');
      } catch {
        title = 'Web source';
      }
    }
    out.push({ title: title.slice(0, 90), uri });
    if (out.length >= 4) break;
  }
  return out;
}

const VOICE_STYLE_MAP: Record<string, string> = {
  Charon:
    'Speak as the iconic cinematic British male AI butler inside a high-tech armored helmet. Impeccable upper-class London Received Pronunciation (RP) accent, silky resonant mid-baritone, effortlessly calm, dry understated wit, unhurried aristocratic poise, razor-crisp consonant articulation, subtle warmth. Never sound bright, perky, hurried, or like a generic customer-service assistant.',
  Fenrir:
    'Speak as a deep, commanding British male AI butler inside an armored HUD. Rich dark bass-baritone with impeccable upper-class Received Pronunciation (RP) English accent, measured unhurried cadence, cool quiet authority, subtle dry sophistication, crisp diction. Zero generic cheerful assistant cadence.',
  Puck:
    'Speak as a sharp, articulate British male gentleman AI with upper-class Received Pronunciation (RP) accent, sleek tenor-baritone warmth, crisp Oxford diction, dry understated workshop wit, smooth composed delivery. Never sound cartoonish or overly enthusiastic.',
  Kore:
    'Speak as a cool, poised British female AI tactical interface with crisp Received Pronunciation (RP) accent, velvet analytical clarity, measured aristocratic cadence, understated intelligence.',
  Zephyr:
    'Speak as a serene, silky British Received Pronunciation (RP) AI interface, low calm composure, precise diction, unhurried holographic poise.',
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  const mediapipeWasmDir = path.resolve(
    __dirname,
    'node_modules/@mediapipe/tasks-vision/wasm'
  );
  if (fs.existsSync(mediapipeWasmDir)) {
    app.use('/mediapipe-wasm', express.static(mediapipeWasmDir, { maxAge: '1d' }));
  }

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      chatModel: CHAT_MODEL,
      ttsModel: TTS_PRIMARY_MODEL,
      configured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // Direct weather lookup endpoint for the interactive Tools panel
  app.get('/api/jarvis/weather', async (req: Request, res: Response) => {
    try {
      const location = typeof req.query.location === 'string' ? req.query.location.trim() : '';
      if (!location) {
        res.status(400).json({ error: 'Location query parameter is required.' });
        return;
      }
      const weather = await fetchLiveWeather(location);
      res.json({ weather });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to fetch weather.',
      });
    }
  });

  // Direct safe math calculation endpoint for the interactive Tools panel
  app.post('/api/jarvis/calculate', (req: Request, res: Response) => {
    try {
      const body = req.body as { expression?: unknown };
      const expression = typeof body.expression === 'string' ? body.expression : '';
      const calculation = evaluateMathExpression(expression);
      res.json({ calculation });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid mathematical expression.',
      });
    }
  });

  app.post('/api/jarvis/chat', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }

      const body = req.body as {
        message?: unknown;
        history?: unknown;
        clientTime?: unknown;
        timezone?: unknown;
        formOfAddress?: unknown;
        assistantContext?: unknown;
        enableWebSearch?: unknown;
        image?: unknown;
      };

      const message = typeof body.message === 'string' ? body.message.trim() : '';
      const rawImage = body.image && typeof body.image === 'object'
        ? (body.image as { mimeType?: unknown; data?: unknown })
        : null;
      const hasValidImage =
        Boolean(rawImage) &&
        typeof rawImage?.mimeType === 'string' &&
        ALLOWED_IMAGE_MIMES.has(rawImage.mimeType) &&
        typeof rawImage?.data === 'string' &&
        rawImage.data.length > 0 &&
        rawImage.data.length < 7_000_000;

      if (!message && !hasValidImage) {
        res.status(400).json({ error: 'Message or image is required.' });
        return;
      }
      if (message.length > 4000) {
        res.status(400).json({ error: 'Message exceeds maximum length of 4,000 characters.' });
        return;
      }

      const rawHistory = Array.isArray(body.history) ? body.history : [];
      const history: ChatTurn[] = rawHistory
        .filter(
          (item): item is ChatTurn =>
            Boolean(item) &&
            typeof item === 'object' &&
            ((item as ChatTurn).role === 'user' || (item as ChatTurn).role === 'model') &&
            typeof (item as ChatTurn).text === 'string' &&
            (item as ChatTurn).text.trim().length > 0
        )
        .slice(-16)
        .map((turn) => ({
          role: turn.role,
          text: turn.text.slice(0, 2000),
        }));

      const clientTime = typeof body.clientTime === 'string' ? body.clientTime.slice(0, 120) : undefined;
      const timezone = typeof body.timezone === 'string' ? body.timezone.slice(0, 80) : undefined;
      const formOfAddress =
        typeof body.formOfAddress === 'string' ? body.formOfAddress.slice(0, 16) : 'sir';
      const contextSummary = summarizeClientContext(body.assistantContext);
      const requestedSearch = body.enableWebSearch === true;
      const nowMs = Date.now();
      const searchCoolingDown = requestedSearch && nowMs < searchQuotaBlockedUntil;
      const useSearch = requestedSearch && !searchCoolingDown;

      const userParts: Part[] = [];
      if (hasValidImage && rawImage) {
        userParts.push({
          inlineData: {
            mimeType: String(rawImage.mimeType),
            data: String(rawImage.data),
          },
        });
      }
      userParts.push({
        text: message || 'Analyze what is visible in this camera snapshot concisely.',
      });

      const contents: Content[] = [
        ...history.map((turn) => ({
          role: turn.role,
          parts: [{ text: turn.text }],
        })),
        {
          role: 'user',
          parts: userParts,
        },
      ];

      const reasoningLens =
        typeof (req.body as { reasoningLens?: unknown }).reasoningLens === 'string'
          ? (req.body as { reasoningLens: string }).reasoningLens
          : 'unified';

      const systemInstruction = buildSystemInstruction(
        clientTime,
        timezone,
        formOfAddress,
        contextSummary,
        reasoningLens
      );

      const hybridTools = useSearch
        ? [{ googleSearch: {} }, { functionDeclarations: JARVIS_FUNCTION_DECLARATIONS }]
        : [{ functionDeclarations: JARVIS_FUNCTION_DECLARATIONS }];
      const fnOnlyTools = [{ functionDeclarations: JARVIS_FUNCTION_DECLARATIONS }];

      let useHybrid = useSearch;
      let searchSkippedForQuota = searchCoolingDown;
      let activeModel = CHAT_MODEL;

      const callModel = async (currentContents: Content[]) => {
        if (useHybrid) {
          try {
            return await withRetry(
              () =>
                ai.models.generateContent({
                  model: activeModel,
                  contents: currentContents,
                  config: {
                    systemInstruction,
                    thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
                    maxOutputTokens: 1024,
                    tools: hybridTools,
                    toolConfig: { includeServerSideToolInvocations: true },
                  },
                }),
              1
            );
          } catch (hybridErr) {
            const st = getErrorStatus(hybridErr);
            if (st === 400 || st === 429) {
              console.warn('[jarvis/chat] Hybrid search+tools fallback:', st);
              if (st === 429) {
                searchSkippedForQuota = true;
                searchQuotaBlockedUntil = Date.now() + SEARCH_COOLDOWN_MS;
              }
              useHybrid = false;
            } else {
              throw hybridErr;
            }
          }
        }
        try {
          return await withRetry(
            () =>
              ai.models.generateContent({
                model: activeModel,
                contents: currentContents,
                config: {
                  systemInstruction,
                  thinkingConfig: {
                    thinkingLevel:
                      activeModel === CHAT_MODEL ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
                  },
                  maxOutputTokens: 1024,
                  tools: fnOnlyTools,
                },
              }),
            1
          );
        } catch (primaryErr) {
          const st = getErrorStatus(primaryErr);
          if (activeModel === CHAT_MODEL && (st === 404 || st === 429 || st >= 500)) {
            console.warn('[jarvis/chat] Falling back to', CHAT_FALLBACK_MODEL, 'due to', st);
            activeModel = CHAT_FALLBACK_MODEL;
            return withRetry(
              () =>
                ai.models.generateContent({
                  model: activeModel,
                  contents: currentContents,
                  config: {
                    systemInstruction,
                    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                    maxOutputTokens: 1024,
                    tools: fnOnlyTools,
                  },
                }),
              1
            );
          }
          throw primaryErr;
        }
      };

      const actions: ClientAction[] = [];
      const calculations: CalculationResult[] = [];
      let latestWeather: WeatherResult | undefined;
      const allSources = new Map<string, GroundingSource>();

      let response = await callModel(contents);
      for (const s of extractGroundingSources(response)) {
        allSources.set(s.uri, s);
      }

      // Function calling execution loop (max 3 rounds)
      for (let round = 0; round < 3; round++) {
        const fnCalls = response.functionCalls;
        const previousContent = response.candidates?.[0]?.content;
        if (!fnCalls || fnCalls.length === 0 || !previousContent) {
          break;
        }

        const responseParts: Part[] = [];

        for (const call of fnCalls) {
          const name = call.name || '';
          const args = (call.args ?? {}) as Record<string, unknown>;
          let toolResult: Record<string, unknown> = { ok: true };

          try {
            switch (name) {
              case 'set_timer': {
                const durationSeconds = Math.min(
                  86400,
                  Math.max(1, Math.round(Number(args.durationSeconds) || 0))
                );
                const label =
                  typeof args.label === 'string' && args.label.trim()
                    ? args.label.trim().slice(0, 60)
                    : 'Timer';
                const summary = `Timer started: ${label} (${formatDurationHuman(durationSeconds)})`;
                actions.push({
                  type: 'set_timer',
                  payload: { durationSeconds, label },
                  summary,
                });
                toolResult = { ok: true, label, durationSeconds, humanDuration: formatDurationHuman(durationSeconds) };
                break;
              }
              case 'manage_timer': {
                const action = String(args.action || '').toLowerCase();
                const label = typeof args.label === 'string' ? args.label.trim().slice(0, 60) : '';
                actions.push({
                  type: 'manage_timer',
                  payload: { action, label },
                  summary: `Timer ${action.replace('_', ' ')}${label ? `: ${label}` : ''}`,
                });
                toolResult = { ok: true, action, label };
                break;
              }
              case 'set_alarm': {
                const rawTime = String(args.time24 || '').trim();
                const match = rawTime.match(/^(\d{1,2}):(\d{2})$/);
                if (!match) {
                  toolResult = { ok: false, error: 'Alarm time must be in 24-hour HH:MM format.' };
                  break;
                }
                const hh = Number(match[1]);
                const mm = Number(match[2]);
                if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
                  toolResult = { ok: false, error: 'Alarm hour/minute out of range.' };
                  break;
                }
                const time24 = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
                const label =
                  typeof args.label === 'string' && args.label.trim()
                    ? args.label.trim().slice(0, 60)
                    : 'Alarm';
                actions.push({
                  type: 'set_alarm',
                  payload: { time24, label },
                  summary: `Alarm set: ${time24} · ${label}`,
                });
                toolResult = { ok: true, time24, label };
                break;
              }
              case 'cancel_alarm': {
                const label = typeof args.label === 'string' ? args.label.trim().slice(0, 60) : '';
                const all = Boolean(args.all);
                actions.push({
                  type: 'cancel_alarm',
                  payload: { label, all },
                  summary: all ? 'All alarms cancelled' : `Alarm cancelled${label ? `: ${label}` : ''}`,
                });
                toolResult = { ok: true, all, label };
                break;
              }
              case 'control_stopwatch': {
                const action = String(args.action || '').toLowerCase();
                actions.push({
                  type: 'control_stopwatch',
                  payload: { action },
                  summary: `Stopwatch: ${action}`,
                });
                toolResult = { ok: true, action };
                break;
              }
              case 'manage_task': {
                const action = String(args.action || '').toLowerCase();
                const text = typeof args.text === 'string' ? args.text.trim().slice(0, 200) : '';
                actions.push({
                  type: 'manage_task',
                  payload: { action, text },
                  summary:
                    action === 'clear_completed'
                      ? 'Cleared completed tasks'
                      : `Task ${action}: ${text}`,
                });
                toolResult = { ok: true, action, text };
                break;
              }
              case 'add_note': {
                const title =
                  typeof args.title === 'string' && args.title.trim()
                    ? args.title.trim().slice(0, 80)
                    : 'Quick note';
                const content = typeof args.content === 'string' ? args.content.trim().slice(0, 600) : '';
                if (!content) {
                  toolResult = { ok: false, error: 'Note content is required.' };
                  break;
                }
                actions.push({
                  type: 'add_note',
                  payload: { title, content },
                  summary: `Note saved: ${title}`,
                });
                toolResult = { ok: true, title, content };
                break;
              }
              case 'get_weather': {
                const location = String(args.location || '').trim();
                const weather = await fetchLiveWeather(location);
                latestWeather = weather;
                toolResult = { ok: true, weather };
                break;
              }
              case 'calculate': {
                const expr = String(args.expression || '');
                const calc = evaluateMathExpression(expr);
                calculations.push(calc);
                toolResult = { ok: true, expression: calc.expression, result: calc.result };
                break;
              }
              case 'convert_units': {
                const val = Number(args.value);
                const fromUnit = String(args.fromUnit || '');
                const toUnit = String(args.toUnit || '');
                const conv = convertPhysicalUnits(val, fromUnit, toUnit);
                calculations.push(conv);
                toolResult = { ok: true, expression: conv.expression, result: conv.result };
                break;
              }
              case 'get_world_time': {
                const loc = String(args.location || '');
                const wt = resolveWorldTime(loc);
                toolResult = { ok: true, ...wt };
                break;
              }
              case 'roll_or_flip': {
                const rng = runRandomUtility({
                  mode: typeof args.mode === 'string' ? args.mode : 'coin',
                  sides: Number(args.sides),
                  count: Number(args.count),
                  min: Number(args.min),
                  max: Number(args.max),
                });
                toolResult = { ok: true, ...rng };
                break;
              }
              case 'control_interface': {
                const payload: Record<string, unknown> = {};
                const parts: string[] = [];
                if (typeof args.reactorTheme === 'string' && ALLOWED_THEMES.has(args.reactorTheme.toLowerCase())) {
                  payload.reactorTheme = args.reactorTheme.toLowerCase();
                  parts.push(`Reactor mode: ${String(payload.reactorTheme)}`);
                }
                if (typeof args.ambientHum === 'boolean') {
                  payload.ambientHum = args.ambientHum;
                  parts.push(`Ambient hum: ${args.ambientHum ? 'on' : 'off'}`);
                }
                if (typeof args.muteOutput === 'boolean') {
                  payload.muteOutput = args.muteOutput;
                  parts.push(args.muteOutput ? 'Voice muted' : 'Voice unmuted');
                }
                if (
                  typeof args.openTab === 'string' &&
                  ['transcript', 'tools', 'voice'].includes(args.openTab.toLowerCase())
                ) {
                  payload.openTab = args.openTab.toLowerCase();
                  parts.push(`Opened ${String(payload.openTab)}`);
                }
                if (typeof args.focusStage === 'boolean') {
                  payload.focusStage = args.focusStage;
                  parts.push(args.focusStage ? 'Focus stage enabled' : 'Side panel shown');
                }
                if (args.clearTranscript === true) {
                  payload.clearTranscript = true;
                  parts.push('Transcript cleared');
                }
                if (args.openCamera === true) {
                  payload.openCamera = true;
                  parts.push('Opened camera scanner');
                }
                if (typeof args.handTracking === 'boolean') {
                  payload.handTracking = args.handTracking;
                  parts.push(`Hand tracking: ${args.handTracking ? 'on' : 'off'}`);
                }
                if (typeof args.copyText === 'string' && args.copyText.trim()) {
                  payload.copyText = args.copyText.slice(0, 2000);
                  parts.push('Copied to clipboard');
                }
                if (Object.keys(payload).length > 0) {
                  actions.push({
                    type: 'control_interface',
                    payload,
                    summary: parts.join(' · '),
                  });
                }
                toolResult = { ok: true, applied: payload };
                break;
              }
              default:
                toolResult = { ok: false, error: `Unknown tool "${name}".` };
            }
          } catch (toolErr) {
            toolResult = {
              ok: false,
              error: toolErr instanceof Error ? toolErr.message : 'Tool execution error.',
            };
          }

          responseParts.push({
            functionResponse: {
              id: call.id,
              name,
              response: toolResult,
            },
          });
        }

        contents.push(previousContent);
        contents.push({
          role: 'user',
          parts: responseParts,
        });

        response = await callModel(contents);
        for (const s of extractGroundingSources(response)) {
          allSources.set(s.uri, s);
        }
      }

      const rawReply = (response.text ?? '').trim();
      let reply = sanitizeForSpeech(rawReply);

      if (!reply && actions.length > 0) {
        reply = `Done. ${actions.map((a) => a.summary).join('. ')}.`;
      } else if (!reply && calculations.length > 0) {
        reply = calculations.map((c) => `${c.expression} equals ${c.result}`).join('. ') + '.';
      } else if (!reply && latestWeather) {
        reply = `Currently in ${latestWeather.location}, it is ${latestWeather.temperatureC} degrees Celsius and ${latestWeather.condition}.`;
      }

      if (!reply) {
        res.status(502).json({ error: 'Empty reply received from the AI core. Please try again.' });
        return;
      }

      res.json({
        reply,
        model: activeModel,
        actions,
        sources: Array.from(allSources.values()).slice(0, 4),
        weather: latestWeather ?? null,
        calculations,
        searchNote: searchSkippedForQuota
          ? 'Google Search grounding quota reached on this key; answered with Gemini + built-in tools.'
          : null,
      });
    } catch (err) {
      const status = getErrorStatus(err);
      const errorMessage = formatErrorMessage(err, status);
      console.error('[jarvis/chat]', status, err);
      res.status(status).json({ error: errorMessage });
    }
  });

  app.post('/api/jarvis/analyze', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }

      const body = req.body as {
        question?: unknown;
        history?: unknown;
        clientTime?: unknown;
        timezone?: unknown;
        formOfAddress?: unknown;
        reasoningLens?: unknown;
      };

      const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1200) : '';
      if (!question) {
        res.status(400).json({ error: 'A question or scenario is required for analysis.' });
        return;
      }

      const clientTime = typeof body.clientTime === 'string' ? body.clientTime.slice(0, 120) : '';
      const timezone = typeof body.timezone === 'string' ? body.timezone.slice(0, 80) : '';
      const rawAddress = typeof body.formOfAddress === 'string' ? body.formOfAddress : 'sir';
      const safeAddress =
        rawAddress === 'maam' ? "ma'am" : rawAddress === 'none' ? '' : 'sir';
      const lensKey =
        typeof body.reasoningLens === 'string' ? body.reasoningLens.toLowerCase() : 'unified';
      const lensLine = LENS_INSTRUCTIONS[lensKey] ?? LENS_INSTRUCTIONS.unified;

      const recentHistory: string[] = [];
      if (Array.isArray(body.history)) {
        for (const item of body.history.slice(-6)) {
          if (!item || typeof item !== 'object') continue;
          const turn = item as Partial<ChatTurn>;
          if ((turn.role === 'user' || turn.role === 'model') && typeof turn.text === 'string') {
            const snippet = turn.text.trim().slice(0, 260);
            if (snippet) {
              recentHistory.push(`${turn.role === 'user' ? 'User' : 'J.A.R.V.I.S.'}: ${snippet}`);
            }
          }
        }
      }

      const systemInstruction = [
        'You are J.A.R.V.I.S. running your Advanced Possibility Matrix — an analytical multi-conclusion reasoning engine.',
        lensLine,
        FRONTIER_AI_KNOWLEDGE,
        'For any question, dilemma, prediction, strategy, AI comparison, or technical problem, evaluate ALL distinct possible conclusions across the full spectrum of outcomes.',
        'Return exactly 5 sharply differentiated, mutually informative conclusions covering: most_likely (primary probable outcome), optimistic (best-case upside), alternative (unconventional or middle-ground angle), risk (primary downside or failure mode), and wildcard (low-probability high-impact twist).',
        'Assign realistic integer probability weights that reflect genuine uncertainty and sum to roughly 100.',
        'Keep titles crisp (3 to 6 words), reasoning sharp and concrete (1 to 2 sentences, no filler), keyFactor brief (the deciding trigger), and nextStep actionable.',
        `Write spokenReply as 2 to 3 poised, refined British J.A.R.V.I.S. spoken sentences (no markdown, no bullets, no symbols) ${
          safeAddress ? `addressing the user naturally as "${safeAddress}" once` : 'without honorifics'
        }, highlighting the leading conclusion percentage, the main risk or wildcard, and your recommended verdict.`,
        clientTime ? `Current local date/time: ${clientTime}${timezone ? ` (${timezone})` : ''}.` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const promptText =
        recentHistory.length > 0
          ? `Recent conversation context:\n${recentHistory.join('\n')}\n\nAnalyze all possible conclusions for:\n${question}`
          : `Analyze all possible conclusions for:\n${question}`;

      const analysisSchema = {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description: 'One to two sentence analytical overview of the scenario.',
          },
          verdict: {
            type: Type.STRING,
            description: 'Concise recommended conclusion or strategic decision.',
          },
          confidenceLabel: {
            type: Type.STRING,
            description: 'One of: High Certainty, Moderate Spread, High Uncertainty.',
          },
          conclusions: {
            type: Type.ARRAY,
            description: 'Five distinct ranked possible conclusions covering the full spectrum.',
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING, description: 'Short 3-6 word conclusion label.' },
                category: {
                  type: Type.STRING,
                  description:
                    'One of: most_likely, optimistic, alternative, risk, wildcard.',
                },
                probability: {
                  type: Type.INTEGER,
                  description: 'Estimated likelihood percentage from 3 to 90.',
                },
                risk: {
                  type: Type.STRING,
                  description: 'One of: low, moderate, high.',
                },
                reasoning: {
                  type: Type.STRING,
                  description: 'Concrete 1-2 sentence explanation of why this conclusion occurs.',
                },
                keyFactor: {
                  type: Type.STRING,
                  description: 'The single trigger or condition that makes this outcome happen.',
                },
                nextStep: {
                  type: Type.STRING,
                  description: 'Short practical move to leverage or prepare for this outcome.',
                },
              },
              required: [
                'title',
                'category',
                'probability',
                'risk',
                'reasoning',
                'keyFactor',
                'nextStep',
              ],
            },
          },
          assumptions: {
            type: Type.ARRAY,
            description: 'Two to three pivotal unknown variables that could shift probabilities.',
            items: { type: Type.STRING },
          },
          spokenReply: {
            type: Type.STRING,
            description: 'Fluid 2-3 sentence spoken British J.A.R.V.I.S. briefing with zero markdown.',
          },
        },
        required: [
          'summary',
          'verdict',
          'confidenceLabel',
          'conclusions',
          'assumptions',
          'spokenReply',
        ],
      };

      const runAnalysis = async (modelName: string) =>
        ai.models.generateContent({
          model: modelName,
          contents: promptText,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: analysisSchema,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

      let usedModel = CHAT_MODEL;
      let response;
      try {
        response = await withRetry(() => runAnalysis(CHAT_MODEL), 1);
      } catch (primaryErr) {
        console.warn('[jarvis/analyze] Primary model fallback triggered:', primaryErr);
        usedModel = CHAT_FALLBACK_MODEL;
        response = await withRetry(() => runAnalysis(CHAT_FALLBACK_MODEL), 1);
      }

      const rawJson = (response.text ?? '').trim();
      if (!rawJson) {
        res.status(502).json({ error: 'Gemini returned an empty analysis payload.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as {
        summary?: unknown;
        verdict?: unknown;
        confidenceLabel?: unknown;
        conclusions?: Array<Record<string, unknown>>;
        assumptions?: unknown[];
        spokenReply?: unknown;
      };

      const validCategories = new Set([
        'most_likely',
        'optimistic',
        'alternative',
        'risk',
        'wildcard',
      ]);
      const validRisks = new Set(['low', 'moderate', 'high']);

      const rawList = Array.isArray(parsed.conclusions) ? parsed.conclusions.slice(0, 6) : [];
      if (rawList.length === 0) {
        res.status(502).json({ error: 'Analysis did not return any conclusions. Please retry.' });
        return;
      }

      const cleaned = rawList.map((item, idx) => {
        const rawProb = Number(item?.probability);
        const safeProb = Number.isFinite(rawProb) ? Math.max(2, Math.min(95, rawProb)) : 20;
        const cat = String(item?.category || 'alternative').toLowerCase();
        const rsk = String(item?.risk || 'moderate').toLowerCase();
        return {
          id: `c-${Date.now()}-${idx}`,
          index: idx + 1,
          title: sanitizeForSpeech(String(item?.title || `Conclusion ${idx + 1}`)).slice(0, 72),
          category: validCategories.has(cat) ? cat : idx === 0 ? 'most_likely' : 'alternative',
          probability: safeProb,
          risk: validRisks.has(rsk) ? rsk : 'moderate',
          reasoning: sanitizeForSpeech(String(item?.reasoning || '')).slice(0, 340),
          keyFactor: sanitizeForSpeech(String(item?.keyFactor || '')).slice(0, 140),
          nextStep: sanitizeForSpeech(String(item?.nextStep || '')).slice(0, 160),
        };
      });

      // Sort descending by likelihood & normalize strictly to 100%
      cleaned.sort((a, b) => b.probability - a.probability);
      const totalRaw = cleaned.reduce((sum, c) => sum + c.probability, 0) || 100;
      let runningSum = 0;
      const normalized = cleaned.map((c, idx) => {
        if (idx === cleaned.length - 1) {
          const last = Math.max(1, 100 - runningSum);
          return { ...c, index: idx + 1, probability: last };
        }
        const pct = Math.max(1, Math.round((c.probability / totalRaw) * 100));
        runningSum += pct;
        return { ...c, index: idx + 1, probability: pct };
      });
      // Adjust top item if rounding pushed sum past 100
      const finalSum = normalized.reduce((s, c) => s + c.probability, 0);
      if (finalSum !== 100 && normalized.length > 0) {
        normalized[0].probability = Math.max(1, normalized[0].probability + (100 - finalSum));
      }

      const assumptions = Array.isArray(parsed.assumptions)
        ? parsed.assumptions
            .map((a) => sanitizeForSpeech(String(a || '')).slice(0, 180))
            .filter(Boolean)
            .slice(0, 4)
        : [];

      const summary = sanitizeForSpeech(String(parsed.summary || '')).slice(0, 360);
      const verdict = sanitizeForSpeech(String(parsed.verdict || '')).slice(0, 260);
      const confidenceLabel = sanitizeForSpeech(
        String(parsed.confidenceLabel || 'Moderate Spread')
      ).slice(0, 40);
      const spokenReply = sanitizeForSpeech(
        String(parsed.spokenReply || `${summary} ${verdict}`)
      ).slice(0, 900);

      res.json({
        analysis: {
          id: `an-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          question,
          createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          model: usedModel,
          summary,
          verdict,
          confidenceLabel,
          conclusions: normalized,
          assumptions,
          spokenReply,
        },
      });
    } catch (err) {
      const status = getErrorStatus(err);
      const errorMessage = formatErrorMessage(err, status);
      console.error('[jarvis/analyze]', status, err);
      res.status(status).json({ error: errorMessage });
    }
  });

  app.get('/api/jarvis/voice-status', (_req: Request, res: Response) => {
    const fishConfigured = Boolean(process.env.FISH_AUDIO_API_KEY?.trim());
    const defaultFishVoiceId = sanitizeFishVoiceId(process.env.FISH_AUDIO_VOICE_ID);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      fishConfigured,
      defaultFishVoiceId,
    });
  });

  app.get('/api/jarvis/fish-voices', async (req: Request, res: Response) => {
    try {
      const fishKey = process.env.FISH_AUDIO_API_KEY?.trim();
      if (!fishKey) {
        res.status(503).json({
          error: 'Fish Audio API key is not configured. Add FISH_AUDIO_API_KEY in Settings > Secrets.',
        });
        return;
      }

      const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
      const selfOnly = req.query.self === 'true';

      const upstreamUrl = new URL(FISH_AUDIO_MODELS_URL);
      upstreamUrl.searchParams.set('page_size', '12');
      upstreamUrl.searchParams.set('page_number', '1');
      if (rawQuery) {
        upstreamUrl.searchParams.set('title', rawQuery);
      }
      if (selfOnly) {
        upstreamUrl.searchParams.set('self', 'true');
      }

      const upstreamRes = await fetch(upstreamUrl.toString(), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${fishKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10000),
      });

      if (!upstreamRes.ok) {
        if (upstreamRes.status === 401 || upstreamRes.status === 403) {
          res.status(upstreamRes.status).json({
            error: 'Fish Audio authentication failed. Check FISH_AUDIO_API_KEY in Settings > Secrets.',
          });
          return;
        }
        if (upstreamRes.status === 429) {
          res.status(429).json({ error: 'Fish Audio rate limit reached. Try again shortly.' });
          return;
        }
        res.status(502).json({
          error: `Fish Audio voice search failed (${upstreamRes.status}).`,
        });
        return;
      }

      const payload = (await upstreamRes.json()) as {
        items?: Array<Record<string, unknown>>;
      };

      const rawItems = Array.isArray(payload.items) ? payload.items.slice(0, 12) : [];
      const items = rawItems
        .map((item) => {
          const id = sanitizeFishVoiceId(item._id ?? item.id);
          if (!id) return null;
          const title = String(item.title || 'Untitled Voice').trim().slice(0, 80);
          const description = String(item.description || '').trim().slice(0, 140);
          const language = String(item.language || '').trim().slice(0, 24);
          const tags = Array.isArray(item.tags)
            ? item.tags
                .map((t) => String(t || '').trim().slice(0, 24))
                .filter(Boolean)
                .slice(0, 4)
            : [];
          return { id, title, description, language, tags };
        })
        .filter((v): v is NonNullable<typeof v> => v !== null);

      res.setHeader('Cache-Control', 'no-store');
      res.json({ items });
    } catch (err) {
      const isTimeout = err instanceof DOMException && err.name === 'TimeoutError';
      console.error('[jarvis/fish-voices] Upstream request failed');
      res.status(isTimeout ? 504 : 502).json({
        error: isTimeout
          ? 'Fish Audio voice search timed out. Please try again.'
          : 'Unable to reach Fish Audio right now.',
      });
    }
  });

  app.post('/api/jarvis/speak', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        text?: unknown;
        voiceName?: unknown;
        engine?: unknown;
        fishVoiceId?: unknown;
        fishModel?: unknown;
      };

      const rawText = typeof body.text === 'string' ? body.text.trim() : '';
      const text = sanitizeForSpeech(rawText).slice(0, 1800);
      if (!text) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }

      if (body.engine === 'fish') {
        const fishKey = process.env.FISH_AUDIO_API_KEY?.trim();
        if (!fishKey) {
          res.status(503).json({
            error:
              'Fish Audio is not configured yet. Add FISH_AUDIO_API_KEY in Settings > Secrets.',
          });
          return;
        }

        const requestedFishModel =
          typeof body.fishModel === 'string' ? body.fishModel.trim() : 's3-pro';
        const fishModel = ALLOWED_FISH_MODELS.has(requestedFishModel)
          ? requestedFishModel
          : 's3-pro';

        const hasExplicitId =
          typeof body.fishVoiceId === 'string' && body.fishVoiceId.trim().length > 0;
        const explicitId = sanitizeFishVoiceId(body.fishVoiceId);
        if (hasExplicitId && !explicitId) {
          res.status(400).json({
            error: 'Invalid Fish Audio voice reference ID format.',
          });
          return;
        }
        const referenceId = explicitId || sanitizeFishVoiceId(process.env.FISH_AUDIO_VOICE_ID);

        const fishPayload: Record<string, unknown> = {
          text,
          format: 'wav',
          latency: 'balanced',
        };
        if (referenceId) {
          fishPayload.reference_id = referenceId;
        }

        const upstreamRes = await fetch(FISH_AUDIO_TTS_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${fishKey}`,
            'Content-Type': 'application/json',
            model: fishModel,
          },
          body: JSON.stringify(fishPayload),
          signal: AbortSignal.timeout(22000),
        });

        if (!upstreamRes.ok) {
          if (upstreamRes.status === 401 || upstreamRes.status === 403) {
            res.status(upstreamRes.status).json({
              error:
                'Fish Audio authentication failed. Verify FISH_AUDIO_API_KEY in Settings > Secrets.',
            });
            return;
          }
          if (upstreamRes.status === 402 || upstreamRes.status === 429) {
            res.status(upstreamRes.status).json({
              error: 'Fish Audio quota or rate limit reached.',
            });
            return;
          }
          if (upstreamRes.status === 404) {
            res.status(404).json({
              error: 'Fish Audio voice model ID was not found.',
            });
            return;
          }
          res.status(502).json({
            error: `Fish Audio synthesis failed (${upstreamRes.status}).`,
          });
          return;
        }

        const arrayBuf = await upstreamRes.arrayBuffer();
        if (arrayBuf.byteLength < 64 || arrayBuf.byteLength > MAX_TTS_AUDIO_BYTES) {
          res.status(502).json({ error: 'Fish Audio returned an invalid audio payload.' });
          return;
        }

        const audioBuffer = Buffer.from(arrayBuf);
        const contentType = upstreamRes.headers.get('content-type') || '';
        const safeContentType = contentType.includes('mpeg') ? 'audio/mpeg' : 'audio/wav';

        res.setHeader('Content-Type', safeContentType);
        res.setHeader('Content-Length', String(audioBuffer.length));
        res.setHeader('X-TTS-Engine', 'fish');
        res.setHeader('X-TTS-Model', fishModel);
        res.setHeader('Cache-Control', 'no-store');
        res.send(audioBuffer);
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'Gemini API key is not configured for voice synthesis.',
        });
        return;
      }

      const requestedVoice = typeof body.voiceName === 'string' ? body.voiceName : 'Charon';
      const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Charon';
      const style = VOICE_STYLE_MAP[voiceName] ?? VOICE_STYLE_MAP.Charon;

      const synthesize = async (modelName: string) =>
        ttsAi.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text,
                  speechMetadata: {
                    style,
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        });

      let response;
      let usedModel = TTS_PRIMARY_MODEL;
      try {
        response = await withRetry(() => synthesize(TTS_PRIMARY_MODEL), 1);
      } catch (primaryErr) {
        console.warn('[jarvis/speak] Primary TTS fallback triggered:', primaryErr);
        usedModel = TTS_FALLBACK_MODEL;
        response = await withRetry(() => synthesize(TTS_FALLBACK_MODEL), 1);
      }

      const part = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      const base64Audio = part?.inlineData?.data;
      const mimeType = part?.inlineData?.mimeType || 'audio/wav';

      if (!base64Audio) {
        res.status(502).json({ error: 'Voice synthesis returned no audio data.' });
        return;
      }

      const wavBuffer = Buffer.from(base64Audio, 'base64');
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', String(wavBuffer.length));
      res.setHeader('X-TTS-Model', usedModel);
      res.setHeader('Cache-Control', 'no-store');
      res.send(wavBuffer);
    } catch (err) {
      const status = getErrorStatus(err);
      const errorMessage = formatErrorMessage(err, status);
      console.error('[jarvis/speak]', status, err);
      res.status(status).json({ error: errorMessage });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`J.A.R.V.I.S. server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start J.A.R.V.I.S. server:', err);
  process.exit(1);
});
