export interface RecentNotificationContext {
  app: string;
  sender: string;
  text: string;
}

export interface SessionDeviceContext extends Record<string, unknown> {
  online?: boolean;
  localTime?: string;
  battery?: { level?: number; charging?: boolean };
  recentNotifications?: RecentNotificationContext[];
  recentCallSummaries?: string[];
}

/** Accept only the small, expected set of in-memory device fields; discard client-supplied extras. */
export function normalizeChatDeviceContext(raw: unknown): {
  context: SessionDeviceContext | null;
  containsSessionOnlyData: boolean;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { context: null, containsSessionOnlyData: false };
  }
  const input = raw as Record<string, unknown>;
  const context: SessionDeviceContext = {};
  if (typeof input.online === 'boolean') context.online = input.online;
  if (typeof input.localTime === 'string') context.localTime = input.localTime.trim().slice(0, 32);
  if (input.battery && typeof input.battery === 'object' && !Array.isArray(input.battery)) {
    const battery = input.battery as Record<string, unknown>;
    const level = typeof battery.level === 'number' && Number.isFinite(battery.level)
      ? Math.max(0, Math.min(100, Math.round(battery.level)))
      : undefined;
    if (level !== undefined || typeof battery.charging === 'boolean') {
      context.battery = {
        ...(level === undefined ? {} : { level }),
        ...(typeof battery.charging === 'boolean' ? { charging: battery.charging } : {}),
      };
    }
  }

  const cleanString = (value: unknown, max: number) =>
    typeof value === 'string' ? value.trim().slice(0, max) : '';
  const recentNotifications = Array.isArray(input.recentNotifications)
    ? input.recentNotifications.slice(0, 2).map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
        const record = item as Record<string, unknown>;
        const notification = {
          app: cleanString(record.app, 48),
          sender: cleanString(record.sender, 60),
          text: cleanString(record.text, 180),
        };
        return notification.app || notification.sender || notification.text ? notification : null;
      }).filter((item): item is RecentNotificationContext => item !== null)
    : [];
  if (recentNotifications.length) context.recentNotifications = recentNotifications;

  const recentCallSummaries = Array.isArray(input.recentCallSummaries)
    ? input.recentCallSummaries.slice(0, 3)
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().slice(0, 120))
        .filter(Boolean)
    : [];
  if (recentCallSummaries.length) context.recentCallSummaries = recentCallSummaries;

  return {
    context: Object.keys(context).length ? context : null,
    containsSessionOnlyData: recentNotifications.length > 0 || recentCallSummaries.length > 0,
  };
}

/** Tool calls that could save or sync data are disabled on turns that include notification/call context. */
export const SESSION_CONTEXT_WRITE_TOOLS = new Set([
  'save_memory', 'schedule_reminder', 'complete_reminder', 'set_driving_mode',
  'start_mission', 'cancel_mission', 'save_journal', 'manage_lead', 'send_to_relay', 'set_assistant_mood',
]);
