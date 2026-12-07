import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Copy, RotateCcw, Trash2, Volume2 } from 'lucide-react';
import type { TranscriptMessage } from '../types';

interface TranscriptPanelProps {
  messages: TranscriptMessage[];
  activeSpeakingId: string | null;
  onReplay: (message: TranscriptMessage) => void;
  onClear: () => void;
  onQuickPrompt: (prompt: string) => void;
}

const STARTERS = [
  'Set a 5 minute timer labeled Coffee.',
  'What is the live weather in London right now?',
  'Convert 1,200 mph to Mach and kilometers per hour.',
  'Remind me to review the flight plan and run a system check.',
  'What is the latest news in space exploration?',
];

export function TranscriptPanel({
  messages,
  activeSpeakingId,
  onReplay,
  onClear,
  onQuickPrompt,
}: TranscriptPanelProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleCopy = async (msg: TranscriptMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable in restricted iframe
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.07] shrink-0">
        <div>
          <h2 className="font-display text-sm font-semibold text-[#F4F2F2] tracking-wide">
            Transcript
          </h2>
          <p className="text-xs text-[#8E878A] font-mono tabular-nums mt-0.5">
            {messages.length === 0
              ? 'No messages yet'
              : `${messages.length} ${messages.length === 1 ? 'entry' : 'entries'}`}
          </p>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A69FA2] hover:text-white hover:bg-white/[0.06] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto jarvis-scroll px-6 py-5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col justify-between gap-8">
            <div className="pt-1 space-y-2.5">
              <p className="text-sm text-[#D6D0D2] leading-relaxed">
                Say <span className="text-white font-medium">“Jarvis”</span> or{' '}
                <span className="text-white font-medium">“Hey Jarvis”</span> to run timers,
                alarms, stopwatch, live weather, web search, calculations, reminders, notes, or
                camera scans.
              </p>
              <p className="text-xs text-[#8E878A] leading-relaxed">
                You can also manage reactor modes (Crimson, Overdrive, Gold, Cobalt, Stealth) and
                ambient focus hum by voice or in the Tools tab.
              </p>
            </div>

            <div className="space-y-2 border-t border-white/[0.07] pt-5">
              <p className="text-xs font-medium text-[#8E878A]">Try asking</p>
              <div className="divide-y divide-white/[0.06]">
                {STARTERS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => onQuickPrompt(prompt)}
                    className="w-full text-left py-2.5 text-[13.5px] text-[#CFC9CB] hover:text-white transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                  >
                    <span className="leading-snug">{prompt}</span>
                    <span
                      aria-hidden="true"
                      className="text-xs text-red-400/75 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                    >
                      Ask
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <ol className="divide-y divide-white/[0.07]">
            {messages.map((msg) => {
              const isJarvis = msg.role === 'model';
              const isPlaying = activeSpeakingId === msg.id;
              return (
                <li key={msg.id} className="py-4 first:pt-0 last:pb-2 space-y-2">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={
                          isJarvis
                            ? 'font-display font-semibold text-red-400 tracking-wide'
                            : 'font-medium text-[#DED8DA]'
                        }
                      >
                        {isJarvis ? 'J.A.R.V.I.S.' : 'You'}
                      </span>
                      <span aria-hidden="true" className="text-white/20">
                        ·
                      </span>
                      <time className="font-mono tabular-nums text-[#7F787B]">
                        {msg.timestamp}
                      </time>
                      {msg.trigger === 'wake' && (
                        <>
                          <span aria-hidden="true" className="text-white/20">
                            ·
                          </span>
                          <span className="text-[#7F787B] truncate">Wake phrase</span>
                        </>
                      )}
                      {msg.trigger === 'followup' && (
                        <>
                          <span aria-hidden="true" className="text-white/20">
                            ·
                          </span>
                          <span className="text-[#7F787B] truncate">Follow-up</span>
                        </>
                      )}
                      {msg.trigger === 'vision' && (
                        <>
                          <span aria-hidden="true" className="text-white/20">
                            ·
                          </span>
                          <span className="text-[#7F787B] truncate">Visual scan</span>
                        </>
                      )}
                      {msg.trigger === 'alert' && (
                        <>
                          <span aria-hidden="true" className="text-white/20">
                            ·
                          </span>
                          <span className="text-red-300 truncate">Alert</span>
                        </>
                      )}
                      {isJarvis && msg.voiceUsed && (
                        <>
                          <span aria-hidden="true" className="text-white/20">
                            ·
                          </span>
                          <span className="text-[#7F787B] truncate">
                            {msg.voiceUsed === 'studio' ? 'Studio voice' : 'Browser voice'}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isJarvis && (
                        <button
                          type="button"
                          onClick={() => onReplay(msg)}
                          aria-label={isPlaying ? 'Stop playback' : 'Replay voice response'}
                          className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                            isPlaying
                              ? 'text-red-400 bg-red-500/15'
                              : 'text-[#8E878A] hover:text-white hover:bg-white/[0.06]'
                          }`}
                        >
                          {isPlaying ? (
                            <Volume2 className="w-3.5 h-3.5" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopy(msg)}
                        aria-label="Copy message text"
                        className="p-1.5 rounded-md text-[#8E878A] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-3.5 h-3.5 text-red-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {msg.imagePreview && (
                    <img
                      src={msg.imagePreview}
                      alt="Submitted scan frame"
                      className="w-32 h-20 object-cover rounded-md border border-white/[0.1]"
                    />
                  )}

                  <p
                    className={`text-[14.5px] leading-relaxed ${
                      isJarvis ? 'text-[#F2ECEE]' : 'text-[#BFB8BA]'
                    }`}
                  >
                    {msg.text}
                  </p>

                  {msg.actions && msg.actions.length > 0 && (
                    <div className="pt-0.5 text-[11.5px] font-mono text-[#9E989A] space-y-0.5">
                      {msg.actions.map((act, idx) => (
                        <div key={`${msg.id}-act-${idx}`}>— {act}</div>
                      ))}
                    </div>
                  )}

                  {msg.sources && msg.sources.length > 0 && (
                    <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#8E878A]">
                      <span>Sources:</span>
                      {msg.sources.map((src) => (
                        <a
                          key={src.uri}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#C6BFC2] hover:text-white underline decoration-white/25 underline-offset-2 truncate max-w-[200px]"
                        >
                          <span className="truncate">{src.title}</span>
                          <ArrowUpRight className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
