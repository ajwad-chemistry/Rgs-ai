/**
 * AURA AI voice engine configuration & pure decision logic (Phase 8).
 *
 * This module is the shared contract for the WebView UI and the preserved
 * JARVIS engine. It does NOT capture audio, does NOT run a wake-word model and
 * does NOT claim device behaviour. Real Vosk / SpeechRecognizer / TTS wiring
 * is native and is explicitly marked unverified until a device test.
 */
import { AURA_CONFIG } from './config';
import { detectLanguage, type AuraLanguage } from './persona';

export type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';

export type CanonicalVoiceState =
  | 'IDLE'
  | 'INITIALIZING'
  | 'LISTENING'
  | 'PROCESSING'
  | 'RESPONDING'
  | 'SPEAKING'
  | 'INTERRUPTED'
  | 'ERROR';

export function toCanonicalVoiceState(state: VoiceState, opts: { interrupted?: boolean; initializing?: boolean; responding?: boolean } = {}): CanonicalVoiceState {
  if (opts.interrupted) return 'INTERRUPTED';
  if (opts.initializing) return 'INITIALIZING';
  if (opts.responding) return 'RESPONDING';
  switch (state) {
    case 'listening': return 'LISTENING';
    case 'thinking': return 'PROCESSING';
    case 'speaking': return 'SPEAKING';
    case 'error': return 'ERROR';
    default: return 'IDLE';
  }
}

export interface VoiceConfig {
  wakeWord: string;
  wakeWordRequiresConsent: boolean;
  manualMicAlwaysAvailable: boolean;
  handsFreeRequiresAuthorization: boolean;
  bargeIn: boolean;
  echoCancellation: string;
  noiseSuppression: boolean;
  hybrid: string;
  languages: string[];
  defaultLocale: string;
  ttsVoice: string;
  verifiedOnDevice: false;
}

export const VOICE_LOCALES: Record<AuraLanguage, string> = {
  ur: 'ur-PK',
  hi: 'hi-IN',
  hinglish: 'en-PK',
  en: 'en-US',
};

export function buildVoiceConfig(profile: { voiceName?: string; language?: string; wakeWordEnabled?: boolean; proactiveConsent?: boolean } = {}): VoiceConfig {
  return {
    wakeWord: AURA_CONFIG.voice.wakeWord,
    wakeWordRequiresConsent: AURA_CONFIG.voice.wakeWordRequiresConsent,
    manualMicAlwaysAvailable: AURA_CONFIG.voice.manualMicAlwaysAvailable,
    handsFreeRequiresAuthorization: true,
    bargeIn: AURA_CONFIG.voice.bargeIn,
    echoCancellation: AURA_CONFIG.voice.echoCancellation,
    noiseSuppression: true,
    hybrid: AURA_CONFIG.voice.hybrid,
    languages: AURA_CONFIG.voice.languages,
    defaultLocale: VOICE_LOCALES[AURA_CONFIG.persona.defaultLanguage as AuraLanguage] ?? 'en-PK',
    ttsVoice: typeof profile.voiceName === 'string' && profile.voiceName.trim() ? profile.voiceName.trim().slice(0, 32) : 'Kore',
    verifiedOnDevice: false,
  };
}

/** Normalizes transcripts for wake-word matching across scripts. */
export function normalizeTranscript(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

const WAKE_VARIANTS = [
  'hey zoya', 'hi zoya', 'hello zoya', 'zoya', 'hey zoya ji',
  'zoya ji', 'ao zoya', 'suno zoya', 'او زویا', 'زویا',
];

/** Wake word only fires when the user explicitly consented + authorized. */
export function matchWakeWord(
  transcript: string,
  opts: { consent?: boolean; authorized?: boolean; wakeWord?: string } = {},
): { matched: boolean; reason: string; normalized: string } {
  const normalized = normalizeTranscript(transcript);
  if (!opts.consent) return { matched: false, reason: 'Wake word disabled: user consent not granted.', normalized };
  if (!opts.authorized) return { matched: false, reason: 'Hands-free wake word requires explicit authorization.', normalized };
  const configured = normalizeTranscript(opts.wakeWord || AURA_CONFIG.voice.wakeWord);
  const variants = [configured, ...WAKE_VARIANTS];
  const matched = variants.some((v) => v && (normalized === v || normalized.startsWith(`${v} `) || normalized.includes(` ${v} `)));
  return { matched, reason: matched ? 'Wake word matched.' : 'No wake word in transcript.', normalized };
}

export function detectVoiceLanguage(text: string): { language: AuraLanguage; locale: string } {
  const language = detectLanguage(text);
  return { language, locale: VOICE_LOCALES[language] };
}

/** Barge-in is allowed only while speaking and only on real user speech. */
export function shouldBargeIn(state: VoiceState, transcript: string, confidence = 0): boolean {
  if (state !== 'speaking') return false;
  if (!AURA_CONFIG.voice.bargeIn) return false;
  const clean = normalizeTranscript(transcript);
  return clean.length >= 2 && confidence >= 0.3;
}

export interface VoiceSessionState {
  state: VoiceState;
  updatedAt: number;
  echoSuppressed: boolean;
  lastTranscript: string;
  lastLanguage: AuraLanguage;
  interruptions: number;
}

export function createVoiceSession(now = Date.now()): VoiceSessionState {
  return { state: 'idle', updatedAt: now, echoSuppressed: false, lastTranscript: '', lastLanguage: 'hinglish', interruptions: 0 };
}

/** Bounded state machine: no hidden loops, every transition is explicit. */
export function transitionVoice(
  session: VoiceSessionState,
  event: 'start_listening' | 'speech_detected' | 'stop_listening' | 'start_speaking' | 'stop_speaking' | 'error' | 'barge_in',
  payload: { transcript?: string; confidence?: number; now?: number } = {},
): VoiceSessionState {
  const now = payload.now ?? Date.now();
  const next: VoiceSessionState = { ...session, updatedAt: now };
  const transcript = payload.transcript ?? '';
  switch (event) {
    case 'start_listening':
      next.state = 'listening'; next.echoSuppressed = true; break;
    case 'speech_detected':
      next.lastTranscript = transcript.slice(0, 300);
      next.lastLanguage = detectLanguage(transcript);
      break;
    case 'stop_listening':
      next.state = 'thinking'; next.echoSuppressed = false; break;
    case 'start_speaking':
      next.state = 'speaking'; next.echoSuppressed = true; break;
    case 'stop_speaking':
      next.state = 'idle'; next.echoSuppressed = false; break;
    case 'barge_in':
      if (shouldBargeIn(session.state, transcript, payload.confidence)) {
        next.state = 'listening'; next.echoSuppressed = true; next.interruptions += 1;
      }
      break;
    case 'error':
      next.state = 'error'; next.echoSuppressed = false; break;
  }
  return next;
}

export const VOICE_CAPABILITIES = Object.freeze({
  wakeWord: AURA_CONFIG.voice.wakeWord,
  manualMic: 'available (native SpeechRecognizer bridge, v2 APK)',
  handsFree: 'consent + authorization required',
  languages: AURA_CONFIG.voice.languages,
  tts: 'native TextToSpeech bridge, v2 APK',
  bargeIn: 'logic implemented; device verification pending',
  echoCancellation: 'configured; device verification pending',
  hybrid: AURA_CONFIG.voice.hybrid,
  deviceTested: false,
});
