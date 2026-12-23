import { Behavior, Type, type FunctionDeclaration } from '@google/genai';

export const REMOVED_SOCIAL_ACTIONS = new Set([
  'search_and_play_youtube', 'search_youtube', 'youtube_accessibility_action',
  'send_whatsapp_message', 'whatsapp_call', 'call_contact', 'call_number', 'whatsapp_message',
]);
const SOCIAL_HOSTS = [
  'youtube.com', 'youtu.be', 'whatsapp.com', 'wa.me', 'instagram.com', 'facebook.com',
  'fb.com', 'twitter.com', 'x.com', 'tiktok.com', 'linkedin.com', 't.me', 'telegram.me',
  'telegram.org', 'discord.com', 'discord.gg', 'reddit.com', 'threads.net', 'snapchat.com',
  'pinterest.com',
];
export function isRemovedSocialOrCallLink(raw: string): boolean {
  const value = raw.trim();
  if (/^(tel|sms|whatsapp):/i.test(value)) return true;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return SOCIAL_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch { return false; }
}

export interface WeatherResult {
  city: string;
  country?: string;
  temperatureC: number;
  feelsLikeC?: number;
  humidity?: number;
  windKmh: number;
  condition: string;
  summary: string;
}

const WEATHER_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Light rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Light snow',
  80: 'Rain showers',
  95: 'Thunderstorm',
};

export async function fetchWeatherForecast(
  opts: { city?: string; lat?: number; lon?: number },
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<WeatherResult> {
  let lat = opts.lat;
  let lon = opts.lon;
  let resolvedCity = (opts.city || '').trim();
  let country = '';
  const requestSignal = () => signal
    ? AbortSignal.any([signal, AbortSignal.timeout(8_000)])
    : AbortSignal.timeout(8_000);

  if (lat === undefined || lon === undefined) {
    const queryCity = resolvedCity || 'New Delhi';
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(queryCity)}&count=1&language=en&format=json`;
    const geoResp = await fetchImpl(geoUrl, { signal: requestSignal() });
    if (!geoResp.ok) throw new Error('Geocoding lookup failed.');
    const geoData = (await geoResp.json()) as {
      results?: Array<{ name: string; country?: string; latitude: number; longitude: number }>;
    };
    const top = geoData.results?.[0];
    if (!top) throw new Error(`Could not find location "${queryCity}".`);
    lat = top.latitude;
    lon = top.longitude;
    resolvedCity = top.name;
    country = top.country || '';
  }

  const wxUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m';
  const wxResp = await fetchImpl(wxUrl, { signal: requestSignal() });
  if (!wxResp.ok) throw new Error('Weather forecast fetch failed.');
  const wx = (await wxResp.json()) as {
    current?: {
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      weather_code?: number;
      wind_speed_10m?: number;
    };
  };

  const cur = wx.current || {};
  const temp = Math.round(cur.temperature_2m ?? 0);
  const feels = cur.apparent_temperature !== undefined ? Math.round(cur.apparent_temperature) : undefined;
  const humidity = cur.relative_humidity_2m;
  const wind = Math.round(cur.wind_speed_10m ?? 0);
  const condition = WEATHER_CODES[cur.weather_code ?? 0] || 'Variable sky';
  const placeLabel = [resolvedCity || `${lat.toFixed(2)},${lon.toFixed(2)}`, country].filter(Boolean).join(', ');

  return {
    city: resolvedCity || placeLabel,
    country,
    temperatureC: temp,
    feelsLikeC: feels,
    humidity,
    windKmh: wind,
    condition,
    summary: `${placeLabel}: ${temp}°C, ${condition}, wind ${wind} km/h${humidity !== undefined ? `, humidity ${humidity}%` : ''}.`,
  };
}

export const AURA_DEVICE_ACTIONS = new Set([
  'check_battery', 'get_location', 'open_url', 'copy_text', 'vibrate',
  'wakelock_on', 'wakelock_off', 'wakelock_toggle', 'open_hub', 'set_core_state',
  'flashlight_on', 'flashlight_off', 'flashlight_toggle',
  'iris_call_intercept_listen', 'iris_call_intercept_stop', 'iris_call_summary',
  'iris_notification_read_stream', 'iris_notification_stream_stop', 'iris_notification_snapshot', 'iris_notification_reply',
  'iris_tts_speak', 'iris_audio_start_stream', 'iris_audio_stop_stream', 'iris_audio_route',
  'iris_whatsapp_compose', 'iris_overlay_bubble', 'iris_autostart_on_boot', 'iris_oem_battery_exempt',
  'iris_screen_capture_start', 'iris_screen_capture_stop', 'iris_device_call', 'iris_device_alarms',
  'iris_device_media_open', 'iris_device_location_weather', 'iris_app_install_intent',
  'iris_manifest_analyze', 'iris_ghidra_bridge', 'iris_hopper_bridge', 'iris_mitmproxy_capture', 'iris_lldb_tracer',
]);

export const ANDROID_BRIDGE_TOOL_NAMES = new Set([
  'open_app',
  'open_website',
  'search_in_chrome',
  'media_playback_control',
  'set_volume',
  'set_brightness',
  'set_flashlight',
  'go_to_background',
  'click_ui_element',
  'type_text',
  'scroll_screen',
  'press_key',
  'inspect_screen',
]);

export function getUnifiedToolDeclarations(nonBlocking = false): FunctionDeclaration[] {
  const wrap = (decl: FunctionDeclaration): FunctionDeclaration =>
    nonBlocking ? { ...decl, behavior: Behavior.NON_BLOCKING } : decl;

  return [
    wrap({
      name: 'save_memory',
      description:
        'Save an important user fact, person detail, preference, or routine into persistent Yaaddasht memory. Never store passwords, OTPs, PINs, or card numbers.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Short label for the memory.' },
          detail: { type: Type.STRING, description: 'Concise fact to remember.' },
          category: { type: Type.STRING, description: 'One of: person, preference, routine, note, personal, contacts.' },
        },
        required: ['title', 'detail'],
      },
    }),
    wrap({
      name: 'search_memories',
      description: 'Search saved personal Yaaddasht memories by keyword.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING, description: 'Keyword or topic to look up.' },
        },
        required: ['query'],
      },
    }),
    wrap({
      name: 'schedule_reminder',
      description: 'Schedule a timed reminder, alarm, or quick task for the user.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'What to remind the user about.' },
          minutesFromNow: { type: Type.NUMBER, description: 'Delay in minutes from now.' },
          kind: { type: Type.STRING, description: 'One of: reminder, alarm, mission.' },
        },
        required: ['title', 'minutesFromNow'],
      },
    }),
    wrap({
      name: 'complete_reminder',
      description: 'Mark a matching pending reminder or task as done.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING, description: 'Part of the reminder title to mark complete.' },
        },
        required: ['query'],
      },
    }),
    wrap({
      name: 'set_driving_mode',
      description: 'Enable or disable Driving Mode safety shield.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          enabled: { type: Type.BOOLEAN, description: 'True to turn driving mode on, false to turn off.' },
        },
        required: ['enabled'],
      },
    }),
    wrap({
      name: 'start_mission',
      description: 'Start an autonomous multi-step background mission for deep research, content drafting, or planning.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          goal: { type: Type.STRING, description: 'Clear goal or mission statement.' },
        },
        required: ['goal'],
      },
    }),
    wrap({
      name: 'get_mission_status',
      description: 'Check the status and result of active or recently completed background missions.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING, description: 'Optional keyword to filter mission goal.' },
        },
      },
    }),
    wrap({
      name: 'cancel_mission',
      description: 'Cancel a currently running background mission.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          missionId: { type: Type.STRING, description: 'Optional mission ID to cancel.' },
        },
      },
    }),
    wrap({
      name: 'save_journal',
      description: 'Save a personal daily journal note, reflection, or vent log.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          entry: { type: Type.STRING, description: 'Journal text or reflection.' },
          mood: { type: Type.STRING, description: 'Mood tag like happy, focused, stressed, grateful.' },
        },
        required: ['entry'],
      },
    }),
    wrap({
      name: 'manage_lead',
      description: 'Add, update, or list business leads and client follow-ups.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          operation: { type: Type.STRING, description: 'One of: add, update_stage, list.' },
          name: { type: Type.STRING, description: 'Client or lead name.' },
          contact: { type: Type.STRING, description: 'Phone, WhatsApp, or email.' },
          stage: { type: Type.STRING, description: 'One of: new, followup, won.' },
          notes: { type: Type.STRING, description: 'Follow-up notes.' },
        },
        required: ['operation'],
      },
    }),
    wrap({
      name: 'send_to_relay',
      description: 'Send a note, URL, or code snippet to the cross-device PC/Phone Relay clipboard queue.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING, description: 'Short label for the snippet.' },
          content: { type: Type.STRING, description: 'Text, URL, or code to push to relay.' },
          kind: { type: Type.STRING, description: 'One of: text, url, code.' },
        },
        required: ['content'],
      },
    }),
    wrap({
      name: 'set_assistant_mood',
      description: 'Adjust assistant mood, persona, or personality mode.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          mood: { type: Type.STRING, description: 'One of: happy, loving, sulky, angry.' },
          persona: { type: Type.STRING, description: 'Optional persona: calm, friendly, witty, intense.' },
          personality: {
            type: Type.STRING,
            description: 'Optional personality: girlfriend, jarvis_pro, boyfriend.',
          },
        },
      },
    }),
    wrap({
      name: 'get_weather',
      description: 'Fetch live current weather forecast for a city or GPS coordinates.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          city: { type: Type.STRING, description: 'City name, e.g. Mumbai, Delhi, London.' },
          lat: { type: Type.NUMBER, description: 'Optional latitude.' },
          lon: { type: Type.NUMBER, description: 'Optional longitude.' },
        },
      },
    }),
    wrap({
      name: 'open_app',
      description: 'Open an installed Android app on the paired Android phone by app name or package name.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          app_name: { type: Type.STRING, description: 'Name of a non-social installed app, e.g. Calendar, Maps, or Spotify.' },
        },
        required: ['app_name'],
      },
    }),
    wrap({
      name: 'open_website',
      description: 'Open a non-social website URL in the browser or paired Android Chrome. Social-network and calling links are disabled.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          urls: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'List of URLs or domains.' },
          query: { type: Type.STRING, description: 'Single URL or query.' },
        },
      },
    }),
    wrap({
      name: 'set_flashlight',
      description: 'Turn the device flashlight/torch on or off unconditionally.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          enabled: { type: Type.BOOLEAN, description: 'True to turn on, false to turn off.' },
        },
        required: ['enabled'],
      },
    }),
    wrap({
      name: 'set_volume',
      description: 'Adjust media volume on paired Android device (increase, decrease, or set percentage).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: 'increase, decrease, or set.' },
          percentage: { type: Type.INTEGER, description: 'Target 0-100 if set.' },
        },
        required: ['action'],
      },
    }),
    wrap({
      name: 'set_brightness',
      description: 'Adjust screen brightness on paired Android device (increase, decrease, or set percentage).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: 'increase, decrease, or set.' },
          percentage: { type: Type.INTEGER, description: 'Target 0-100 if set.' },
        },
        required: ['action'],
      },
    }),
    wrap({
      name: 'media_playback_control',
      description: 'Control active media playback on paired Android device (play, pause, next, previous, stop).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: 'play, pause, next, previous, or stop.' },
        },
        required: ['action'],
      },
    }),
    wrap({
      name: 'device_action',
      description:
        'Request a supported device action. Safe actions include check_battery, get_location, open_url, copy_text, vibrate, wakelock_on/off, open_hub, set_core_state, flashlight_on/off. IRIS-MX additions use iris_call_intercept_listen/stop/summary, iris_notification_read_stream/stop/snapshot/reply, iris_tts_speak, iris_audio_start_stream/stop_stream/route, iris_whatsapp_compose, iris_overlay_bubble, iris_autostart_on_boot, iris_oem_battery_exempt, iris_screen_capture_start/stop, iris_device_call, iris_device_alarms, iris_device_media_open, iris_device_location_weather, iris_app_install_intent, iris_manifest_analyze, iris_ghidra_bridge, iris_hopper_bridge, iris_mitmproxy_capture, or iris_lldb_tracer. For IRIS actions, put structured arguments in target as a JSON object; use text for a reply/message or JSON options as specified. Examples: notification reply target {\"key\":\"notification-key\"}; WhatsApp target {\"contact\":\"one contact\"} plus text; media/app opening target {\"kind\":\"app|spotify|youtube|geo|tel|sms|web\",\"query\":\"name or destination\"}; alarms target {\"action\":\"set_alarm|set_timer|show_timers|calendar_read|calendar_write\",\"options\":{...}}; device call target {\"action\":\"dial|answer|reject|hangup\",\"target\":\"number or contact\"}. Device actions are requests, not proof of completion: Android may show permission or confirmation UI. Never claim a consequential action completed until the device confirms it. WhatsApp composition shows an upfront Terms-of-Service warning, creates one draft, and never sends automatically; for app opening, use kind=app rather than a WhatsApp link.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: 'Supported action identifier from the description; unknown actions are rejected.' },
          target: { type: Type.STRING, description: 'Optional target or JSON-encoded argument object for an IRIS action.' },
          text: { type: Type.STRING, description: 'Optional plain-text payload or JSON options for alarms/calendar.' },
        },
        required: ['action'],
      },
    }),
  ];
}
