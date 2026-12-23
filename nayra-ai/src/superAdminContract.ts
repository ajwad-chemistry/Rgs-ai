/**
 * Pure Super Admin Firestore schema & moderation rules helpers.
 *
 * Shared Firebase Project ID: imagined-vertex-m9brs
 * Named Firestore Database ID: ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303
 */

export const SUPER_ADMIN_PROJECT_ID = 'imagined-vertex-m9brs';
export const SUPER_ADMIN_DATABASE_ID =
  'ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303';

export type AccountStatus = 'active' | 'banned' | 'suspended';
export type AnnouncementSeverity = 'info' | 'warning' | 'critical';
export type MessageDeliveryStatus = 'sent' | 'read';

export interface UserIdentityInput {
  uid: string;
  email: string;
  displayName?: string | null;
  photoURL?: string | null;
  emailVerified: boolean;
}

export interface ModerationState {
  status: AccountStatus;
  blocked: boolean;
  banReason: string | null;
  suspendReason: string | null;
  suspendExpiresAtMs: number | null;
  suspendExpiresLabel: string | null;
}

export interface InboxMessageItem {
  id: string;
  title: string;
  body: string;
  senderEmail: string;
  createdAtMs: number;
  deliveryStatus: MessageDeliveryStatus;
  readAtMs: number | null;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  severity: AnnouncementSeverity;
  active: boolean;
  createdAtMs: number;
}

export const LOCKED_USER_UPDATE_FIELDS = new Set([
  'uid',
  'email',
  'status',
  'aiUsageCount',
  'toolExecutionCount',
  'banReason',
  'suspendReason',
  'suspendExpiresAt',
  'createdAt',
]);

export function sanitizeDisplayName(name?: string | null): string {
  const clean = String(name || '').trim().slice(0, 120);
  return clean.length > 0 ? clean : 'AURA User';
}

export function sanitizePhotoUrl(url?: string | null): string | undefined {
  const clean = String(url || '').trim();
  if (!clean) return undefined;
  return clean.slice(0, 1024);
}

export function buildSuperAdminUserCreatePayload<T>(
  user: UserIdentityInput,
  serverTimestampValue: T,
): Record<string, unknown> {
  if (!user.uid) throw new Error('Firebase Auth uid is required.');
  if (!user.emailVerified) throw new Error('Verified Google email is required.');
  const email = String(user.email || '').trim().toLowerCase();
  if (!email) throw new Error('Google account email is required.');

  const payload: Record<string, unknown> = {
    uid: user.uid,
    email,
    displayName: sanitizeDisplayName(user.displayName),
    status: 'active',
    aiUsageCount: 0,
    toolExecutionCount: 0,
    createdAt: serverTimestampValue,
    lastLoginAt: serverTimestampValue,
    lastActivityAt: serverTimestampValue,
    updatedAt: serverTimestampValue,
  };

  const photo = sanitizePhotoUrl(user.photoURL);
  if (photo) {
    payload.photoURL = photo;
  }
  return payload;
}

export function buildSuperAdminUserUpdatePayload<T>(
  user: Pick<UserIdentityInput, 'displayName' | 'photoURL' | 'emailVerified'>,
  serverTimestampValue: T,
): Record<string, unknown> {
  if (!user.emailVerified) throw new Error('Verified Google email is required.');
  const payload: Record<string, unknown> = {
    displayName: sanitizeDisplayName(user.displayName),
    lastLoginAt: serverTimestampValue,
    lastActivityAt: serverTimestampValue,
    updatedAt: serverTimestampValue,
  };
  const photo = sanitizePhotoUrl(user.photoURL);
  if (photo) {
    payload.photoURL = photo;
  }
  return payload;
}

export function buildActivityHeartbeatPayload<T>(
  serverTimestampValue: T,
): Record<string, unknown> {
  return {
    lastActivityAt: serverTimestampValue,
    updatedAt: serverTimestampValue,
  };
}

export function buildMessageReadPayload<T>(
  serverTimestampValue: T,
): { deliveryStatus: 'read'; readAt: T } {
  return {
    deliveryStatus: 'read',
    readAt: serverTimestampValue,
  };
}

export function extractTimestampMs(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object') {
    const obj = value as { toDate?: () => Date; toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.toDate === 'function') return obj.toDate().getTime();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function evaluateModerationAccess(
  docData: Record<string, unknown> | null | undefined,
  nowMs: number = Date.now(),
): ModerationState {
  if (!docData) {
    return {
      status: 'active',
      blocked: false,
      banReason: null,
      suspendReason: null,
      suspendExpiresAtMs: null,
      suspendExpiresLabel: null,
    };
  }

  const rawStatus = String(docData.status || 'active').toLowerCase();
  if (rawStatus === 'banned') {
    return {
      status: 'banned',
      blocked: true,
      banReason: String(docData.banReason || 'Account permanently banned by Super Admin.'),
      suspendReason: null,
      suspendExpiresAtMs: null,
      suspendExpiresLabel: null,
    };
  }

  if (rawStatus === 'suspended') {
    const expiresMs = extractTimestampMs(docData.suspendExpiresAt);
    const stillSuspended = expiresMs === null || expiresMs > nowMs;
    return {
      status: stillSuspended ? 'suspended' : 'active',
      blocked: stillSuspended,
      banReason: null,
      suspendReason: stillSuspended
        ? String(docData.suspendReason || 'Account temporarily suspended by Super Admin.')
        : null,
      suspendExpiresAtMs: expiresMs,
      suspendExpiresLabel: expiresMs !== null ? new Date(expiresMs).toLocaleString() : 'Indefinite',
    };
  }

  return {
    status: 'active',
    blocked: false,
    banReason: null,
    suspendReason: null,
    suspendExpiresAtMs: null,
    suspendExpiresLabel: null,
  };
}
