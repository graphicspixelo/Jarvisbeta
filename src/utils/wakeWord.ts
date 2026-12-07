export interface WakeWordMatch {
  matched: boolean;
  wakePhrase: string;
  command: string;
}

const PHONETIC_JARVIS_ALIASES = [
  'hey jarvis',
  'okay jarvis',
  'ok jarvis',
  'hi jarvis',
  'yo jarvis',
  'hello jarvis',
  'excuse me jarvis',
  'jarvis',
  'hey jarvus',
  'jarvus',
  'hey jarves',
  'jarves',
  'hey jarvas',
  'jarvas',
  'hey jarviz',
  'jarviz',
  'hey javis',
  'javis',
  'hey gervis',
  'gervis',
  'hey charvis',
  'hey j.a.r.v.i.s',
  'j.a.r.v.i.s',
  'j a r v i s',
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function detectWakeWord(
  rawTranscript: string,
  customWakeWords: string[] = []
): WakeWordMatch {
  const cleaned = rawTranscript.trim();
  if (!cleaned) {
    return { matched: false, wakePhrase: '', command: '' };
  }

  const normalizedCustom = customWakeWords
    .map((phrase) => phrase.trim().toLowerCase())
    .filter((phrase) => phrase.length >= 2);

  // Deduplicate and sort longest-first so "hey jarvis" matches before "jarvis"
  const candidates = Array.from(
    new Set([...normalizedCustom, ...PHONETIC_JARVIS_ALIASES])
  ).sort((a, b) => b.length - a.length);

  for (const phrase of candidates) {
    const flexiblePattern = escapeRegex(phrase).replace(/\s+/g, '[\\s,.-]+');
    const regex = new RegExp(`(?:^|[\\s,.;:!?])(${flexiblePattern})(?:$|[\\s,.;:!?]+)(.*)$`, 'i');
    const match = cleaned.match(regex);
    if (match) {
      const matchedPhrase = (match[1] || phrase).trim();
      const trailing = (match[2] || '')
        .replace(/^[,.:;!?—\-\s]+/, '')
        .trim();
      return {
        matched: true,
        wakePhrase: matchedPhrase,
        command: trailing,
      };
    }
  }

  return { matched: false, wakePhrase: '', command: '' };
}
