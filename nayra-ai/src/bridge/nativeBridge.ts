export interface NayraNativeBridge {
  isNativeApp?: () => boolean;
  startVoiceInput?: () => void;
  stopVoiceInput?: () => void;
  speakText?: (text: string) => void;
  speakWithLang?: (text: string, lang: string) => void;
  stopSpeaking?: () => void;
  openSettings?: () => void;
  startBrowserSignIn?: (authUrl: string) => void;
  startFloatingOrb?: () => void;
  stopFloatingOrb?: () => void;
  setFloatingOrbState?: (state: string) => void;
  getPermissionStatus?: () => string;
  requestMicPermission?: () => void;
  requestLocationPermission?: () => void;
  requestNotificationPermission?: () => void;
}

export interface NayraNativeHooks {
  onNativeVoiceTap?: () => void;
  onNativeOpenChat?: () => void;
  onNativeTriggerSignIn?: () => void;
  onNativeAuthCallback?: (callbackUrl: string) => Promise<void> | void;
  onNativeSpeechResult?: (text: string) => void;
  onNativeSpeechPartial?: (text: string) => void;
  onNativeVoiceError?: (error: string) => void;
  onNativePermissionsChanged?: (json: string) => void;
}

export function getNativeBridge(): NayraNativeBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { NAYRA_NATIVE?: NayraNativeBridge };
  return w.NAYRA_NATIVE || null;
}

export function notifyNativeOrbState(stateId: string): void {
  const bridge = getNativeBridge();
  if (bridge && typeof bridge.setFloatingOrbState === 'function') {
    try {
      bridge.setFloatingOrbState(String(stateId || 'idle'));
    } catch {
      // ignore if native bridge method is unavailable
    }
  }
}

export function resolveBrowserAuthOrigin(): string {
  if (typeof window === 'undefined') return '';
  const w = window as unknown as {
    NAYRA_APP_URL?: string;
    NAYRA_API_BASE?: string;
  };
  const candidates = [
    w.NAYRA_APP_URL,
    w.NAYRA_API_BASE,
    window.location.origin.includes('appassets.androidplatform.net') ? '' : window.location.origin,
  ];
  for (const c of candidates) {
    if (c && /^https:\/\//i.test(c)) {
      return c.replace(/\/+$/, '');
    }
  }
  return '';
}
