import { stripMarkdownForPlainText } from './wafulaFormat';

/**
 * Cleans assistant text for natural speech playback so Wafula never reads
 * raw markdown punctuation, stray symbols, or long URLs aloud.
 */
export function prepareTextForSpeech(rawText: string): string {
  const plain = stripMarkdownForPlainText(String(rawText || ''))
    .replace(/https?:\/\/\S+/gi, 'the linked source')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.slice(0, 3500);
}

/**
 * Selects the clearest, most natural browser voice available for Kenyan learners
 * in English or Kiswahili. Falls back cleanly to browser default if none match.
 */
export function pickWafulaVoice(
  voices: SpeechSynthesisVoice[],
  language: 'en' | 'sw' = 'en'
): SpeechSynthesisVoice | null {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const preferredPatterns =
    language === 'sw'
      ? [/^sw(-ke|-tz)?/i, /swahili/i, /^en-ke/i, /^en-gb/i]
      : [/^en-ke/i, /^en-za/i, /^en-ng/i, /^en-gb/i, /google uk english female/i, /google us english/i, /^en-/i];

  for (const pattern of preferredPatterns) {
    const match = voices.find((v) => pattern.test(v.lang) || pattern.test(v.name));
    if (match) return match;
  }
  return voices[0] || null;
}

/**
 * Speaks a Wafula response with calm, warm, mentor-like pacing.
 */
export function speakWafulaText(
  rawText: string,
  language: 'en' | 'sw',
  callbacks?: { onEnd?: () => void; onError?: () => void }
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    callbacks?.onError?.();
    return false;
  }
  const text = prepareTextForSpeech(rawText);
  if (!text) {
    callbacks?.onEnd?.();
    return false;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = language === 'sw' ? 'sw-KE' : 'en-GB';
  utterance.rate = 0.96;
  utterance.pitch = 1.02;

  const voices = window.speechSynthesis.getVoices?.() ?? [];
  const chosen = pickWafulaVoice(voices, language);
  if (chosen) utterance.voice = chosen;

  utterance.onend = () => callbacks?.onEnd?.();
  utterance.onerror = () => callbacks?.onError?.();
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopWafulaSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function isBrowserSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
}
