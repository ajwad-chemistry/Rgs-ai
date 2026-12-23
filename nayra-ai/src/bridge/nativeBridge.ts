export interface NayraNativeBridge {
  isNativeApp?: () => boolean;
  startVoiceInput?: () => void;
  stopVoiceInput?: () => void;
  startListeningWithLang?: (lang: string) => void;
  startListeningWithSession?: (lang: string, sessionId: string) => void;
  speakText?: (text: string) => void;
  speakWithLang?: (text: string, lang: string) => void;
  speakWithSession?: (text: string, lang: string, requestId: string) => void;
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
  call_intercept_listen?: (announce: boolean, autoAnswer: boolean) => string;
  call_intercept_stop?: () => string;
  call_summary?: () => string;
  clear_iris_session?: () => string;
  notification_read_stream?: (filterAppsJson: string, readAloud: boolean) => string;
  notification_stream_stop?: () => string;
  notification_snapshot?: (filterAppsJson: string) => string;
  notification_reply?: (notificationKey: string, text: string) => string;
  tts_speak?: (text: string, interrupt: boolean) => string;
  set_iris_sound_enabled?: (enabled: boolean) => string;
  audio_start_stream?: (sampleRate: number, channels: number, format: string) => string;
  audio_stop_stream?: () => string;
  audio_play_pcm?: (base64: string, volume: number) => string;
  audio_route?: (route: 'earpiece' | 'speaker' | 'bluetooth') => string;
  whatsapp_compose?: (contact: string, message: string, sendImmediately: boolean) => string;
  overlay_bubble_show?: (visible: boolean, position: string) => string;
  autostart_on_boot?: (enabled: boolean) => string;
  oem_battery_exempt_request?: (oem: string) => string;
  screen_capture_start?: (fps: number, purpose: string) => string;
  screen_capture_stop?: () => string;
  device_call?: (action: 'dial' | 'answer' | 'reject' | 'hangup', target: string) => string;
  device_alarms?: (action: string, optionsJson: string) => string;
  device_media_open?: (kind: string, query: string) => string;
  device_location_weather?: (action: 'get_location' | 'navigate' | 'weather', destination: string, locationMode: string) => string;
  app_install_intent?: (apkRef: string) => string;
  rea_ghidra_bridge?: (binary: string, action: string) => string;
  rea_hopper_bridge?: (binary: string, script: string) => string;
  rea_mitmproxy_capture?: (target: string, durationSeconds: number, filters: string) => string;
  rea_lldb_tracer?: (process: string, breakpoints: string, durationSeconds: number) => string;
  rea_manifest_analyze?: (apkPath: string, mode: string) => string;
}

export interface NayraNativeHooks {
  onNativeVoiceTap?: () => void;
  onNativeOpenChat?: () => void;
  onVoiceResult?: (text: string, sessionId?: string) => void;
  onVoiceLevel?: (level: string, sessionId?: string) => void;
  onVoiceStatus?: (message: string, sessionId?: string) => void;
  onVoiceError?: (message: string, sessionId?: string) => void;
  onTtsStart?: (requestId?: string) => void;
  onTtsDone?: (requestId?: string) => void;
  onNativeTriggerSignIn?: () => void;
  onNativeAuthCallback?: (callbackUrl: string) => Promise<void> | void;
  onNativeSpeechResult?: (text: string) => void;
  onNativeSpeechPartial?: (text: string) => void;
  onNativeVoiceError?: (error: string) => void;
  onNativePermissionsChanged?: (json: string) => void;
  onIrisEvent?: (name: string, payload: Record<string, unknown>) => void;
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
  const isBundledAssetOrigin = window.location.hostname.toLowerCase() === 'appassets.androidplatform.net';
  const candidates = [
    { value: w.NAYRA_APP_URL, originOnly: false },
    { value: isBundledAssetOrigin ? '' : window.location.origin, originOnly: false },
    { value: w.NAYRA_API_BASE, originOnly: true },
  ];
  for (const candidate of candidates) {
    if (!candidate.value) continue;
    try {
      const url = new URL(candidate.value);
      if (url.protocol === 'https:' && url.hostname && !url.username && !url.password) {
        return candidate.originOnly ? url.origin : url.toString().replace(/\/+$/, '');
      }
    } catch {
      // Ignore invalid configuration and try the next trusted HTTPS candidate.
    }
  }
  return '';
}
