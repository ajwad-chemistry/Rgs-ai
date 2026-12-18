import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, type User } from './firebase';
import {
  buildActivityHeartbeatPayload,
  buildMessageReadPayload,
  buildSuperAdminUserCreatePayload,
  buildSuperAdminUserUpdatePayload,
  evaluateModerationAccess,
  extractTimestampMs,
  type AnnouncementItem,
  type InboxMessageItem,
  type ModerationState,
} from './superAdminContract';

export interface ProfileStatsSnapshot {
  status: 'active' | 'banned' | 'suspended';
  aiUsageCount: number;
  toolExecutionCount: number;
  createdAtMs: number | null;
  lastLoginAtMs: number | null;
  lastActivityAtMs: number | null;
}

const DEFAULT_PROFILE_STATS: ProfileStatsSnapshot = {
  status: 'active',
  aiUsageCount: 0,
  toolExecutionCount: 0,
  createdAtMs: null,
  lastLoginAtMs: null,
  lastActivityAtMs: null,
};

const DEFAULT_MODERATION: ModerationState = {
  status: 'active',
  blocked: false,
  banReason: null,
  suspendReason: null,
  suspendExpiresAtMs: null,
  suspendExpiresLabel: null,
};

export class SuperAdminSyncManager {
  private uid: string | null = null;
  private unsubscribers: Unsubscribe[] = [];
  private announcementUnsub: Unsubscribe | null = null;
  private suspendRecheckTimer: number | null = null;
  private lastDocData: Record<string, unknown> | null = null;
  private lastActivityTouchMs = 0;
  private userProfileSynced = false;

  private moderation: ModerationState = { ...DEFAULT_MODERATION };
  private profileStats: ProfileStatsSnapshot = { ...DEFAULT_PROFILE_STATS };
  private messages: InboxMessageItem[] = [];
  private announcements: AnnouncementItem[] = [];

  private moderationListeners = new Set<(state: ModerationState) => void>();
  private profileStatsListeners = new Set<(stats: ProfileStatsSnapshot) => void>();
  private inboxListeners = new Set<(messages: InboxMessageItem[]) => void>();
  private announcementListeners = new Set<(items: AnnouncementItem[]) => void>();

  getModerationState(): ModerationState {
    return this.moderation;
  }

  getProfileStats(): ProfileStatsSnapshot {
    return this.profileStats;
  }

  getInboxMessages(): InboxMessageItem[] {
    return this.messages;
  }

  getAnnouncements(): AnnouncementItem[] {
    return this.announcements;
  }

  onModerationChange(cb: (state: ModerationState) => void): () => void {
    this.moderationListeners.add(cb);
    cb(this.moderation);
    return () => this.moderationListeners.delete(cb);
  }

  onProfileStatsChange(cb: (stats: ProfileStatsSnapshot) => void): () => void {
    this.profileStatsListeners.add(cb);
    cb(this.profileStats);
    return () => this.profileStatsListeners.delete(cb);
  }

  onInboxChange(cb: (messages: InboxMessageItem[]) => void): () => void {
    this.inboxListeners.add(cb);
    cb(this.messages);
    return () => this.inboxListeners.delete(cb);
  }

  onAnnouncementsChange(cb: (items: AnnouncementItem[]) => void): () => void {
    this.announcementListeners.add(cb);
    cb(this.announcements);
    return () => this.announcementListeners.delete(cb);
  }

  private emitModeration(next: ModerationState) {
    this.moderation = next;
    for (const cb of this.moderationListeners) {
      try {
        cb(next);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private emitProfileStats(next: ProfileStatsSnapshot) {
    this.profileStats = next;
    for (const cb of this.profileStatsListeners) {
      try {
        cb(next);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private emitInbox(next: InboxMessageItem[]) {
    this.messages = next;
    for (const cb of this.inboxListeners) {
      try {
        cb(next);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private emitAnnouncements(next: AnnouncementItem[]) {
    this.announcements = next;
    for (const cb of this.announcementListeners) {
      try {
        cb(next);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private clearSuspendTimer() {
    if (this.suspendRecheckTimer !== null) {
      clearTimeout(this.suspendRecheckTimer);
      this.suspendRecheckTimer = null;
    }
  }

  private applyModerationFromDoc(data: Record<string, unknown> | null) {
    this.lastDocData = data;
    this.clearSuspendTimer();
    const evaluated = evaluateModerationAccess(data, Date.now());
    this.emitModeration(evaluated);
    this.emitProfileStats({
      status: evaluated.status,
      aiUsageCount: Number(data?.aiUsageCount || 0),
      toolExecutionCount: Number(data?.toolExecutionCount || 0),
      createdAtMs: extractTimestampMs(data?.createdAt),
      lastLoginAtMs: extractTimestampMs(data?.lastLoginAt),
      lastActivityAtMs: extractTimestampMs(data?.lastActivityAt),
    });
    if (
      evaluated.status === 'suspended' &&
      evaluated.blocked &&
      evaluated.suspendExpiresAtMs !== null
    ) {
      const waitMs = Math.max(1000, Math.min(2_147_483_000, evaluated.suspendExpiresAtMs - Date.now() + 250));
      this.suspendRecheckTimer = window.setTimeout(() => {
        this.applyModerationFromDoc(this.lastDocData);
      }, waitMs);
    }
  }

  stopUserSession() {
    this.clearSuspendTimer();
    for (const unsub of this.unsubscribers) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    this.unsubscribers = [];
    this.uid = null;
    this.lastDocData = null;
    this.userProfileSynced = false;
    this.emitModeration({ ...DEFAULT_MODERATION });
    this.emitProfileStats({ ...DEFAULT_PROFILE_STATS });
    this.emitInbox([]);
  }

  stopAnnouncements() {
    if (this.announcementUnsub) {
      try {
        this.announcementUnsub();
      } catch {
        // ignore
      }
      this.announcementUnsub = null;
    }
  }

  startAnnouncementsListener() {
    this.stopAnnouncements();
    const attach = (useOrdered: boolean) => {
      const q = useOrdered
        ? query(
            collection(db, 'announcements'),
            where('active', '==', true),
            orderBy('createdAt', 'desc'),
          )
        : query(collection(db, 'announcements'), where('active', '==', true));

      this.announcementUnsub = onSnapshot(
        q,
        (snap) => {
          const items: AnnouncementItem[] = snap.docs
            .map((d) => {
              const data = d.data();
              const sev = String(data.severity || 'info').toLowerCase();
              const severity: AnnouncementItem['severity'] =
                sev === 'critical' || sev === 'warning' ? sev : 'info';
              return {
                id: d.id,
                title: String(data.title || 'Announcement'),
                body: String(data.body || ''),
                severity,
                active: Boolean(data.active),
                createdAtMs: extractTimestampMs(data.createdAt) ?? Date.now(),
              };
            })
            .filter((item) => item.active)
            .sort((a, b) => b.createdAtMs - a.createdAtMs);
          this.emitAnnouncements(items);
        },
        (err) => {
          const msg = err instanceof Error ? err.message : String(err);
          if (useOrdered && (msg.includes('index') || msg.includes('failed-precondition'))) {
            this.stopAnnouncements();
            attach(false);
            return;
          }
          console.warn('Announcements listener error:', msg);
        },
      );
    };

    attach(true);
  }

  async syncUserOnSignIn(user: User): Promise<void> {
    if (!user.emailVerified || !user.email) {
      throw new Error('Verified Google email is required by AURA AI security rules.');
    }
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    const identity = {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      photoURL: user.photoURL,
      emailVerified: user.emailVerified,
    };
    if (!snap.exists()) {
      await setDoc(userRef, buildSuperAdminUserCreatePayload(identity, serverTimestamp()));
    } else {
      await updateDoc(userRef, buildSuperAdminUserUpdatePayload(identity, serverTimestamp()));
    }
    this.userProfileSynced = true;
    this.lastActivityTouchMs = Date.now();
  }

  async startForUser(user: User): Promise<void> {
    if (!user.emailVerified) {
      this.stopUserSession();
      return;
    }
    if (this.uid === user.uid && this.unsubscribers.length > 0) {
      return;
    }
    this.stopUserSession();
    this.uid = user.uid;

    try {
      await this.syncUserOnSignIn(user);
    } catch (err) {
      console.warn('Initial /users/{uid} sync warning:', err);
    }
    if (this.uid !== user.uid) return;

    // 1. Real-time ban & suspension enforcement on /users/{uid}
    this.unsubscribers.push(
      onSnapshot(
        doc(db, 'users', user.uid),
        (snap) => {
          if (!snap.exists()) {
            this.applyModerationFromDoc(null);
            return;
          }
          this.applyModerationFromDoc(snap.data() as Record<string, unknown>);
        },
        (err) => {
          console.warn('Moderation snapshot error:', err.message);
        },
      ),
    );

    // 2. Direct Admin Inbox Messages (/users/{uid}/messages)
    const attachMessages = (useOrdered: boolean) => {
      const msgQuery = useOrdered
        ? query(
            collection(db, 'users', user.uid, 'messages'),
            orderBy('createdAt', 'desc'),
          )
        : collection(db, 'users', user.uid, 'messages');

      const unsub = onSnapshot(
        msgQuery,
        (snap) => {
          const items: InboxMessageItem[] = snap.docs
            .map((d) => {
              const data = d.data();
              const rawStatus = String(data.deliveryStatus || 'sent').toLowerCase();
              return {
                id: d.id,
                title: String(data.title || 'Admin Message'),
                body: String(data.body || ''),
                senderEmail: String(data.senderEmail || 'Super Admin'),
                createdAtMs: extractTimestampMs(data.createdAt) ?? Date.now(),
                deliveryStatus: (rawStatus === 'read' ? 'read' : 'sent') as InboxMessageItem['deliveryStatus'],
                readAtMs: extractTimestampMs(data.readAt),
              };
            })
            .sort((a, b) => b.createdAtMs - a.createdAtMs);
          this.emitInbox(items);
        },
        (err) => {
          const msg = err instanceof Error ? err.message : String(err);
          if (useOrdered && msg.includes('index')) {
            attachMessages(false);
            return;
          }
          console.warn('Inbox messages listener error:', msg);
        },
      );
      this.unsubscribers.push(unsub);
    };

    attachMessages(true);
    this.startAnnouncementsListener();
  }

  async markInboxMessageRead(messageId: string): Promise<void> {
    const user = auth.currentUser;
    if (!user || !user.emailVerified || !messageId) return;
    const found = this.messages.find((m) => m.id === messageId);
    if (found && found.deliveryStatus === 'read') return;
    const msgRef = doc(db, 'users', user.uid, 'messages', messageId);
    await updateDoc(msgRef, buildMessageReadPayload(serverTimestamp()));
  }

  async touchActivity(): Promise<void> {
    const user = auth.currentUser;
    if (!user || !user.emailVerified) return;
    if (!this.userProfileSynced) {
      try {
        await this.syncUserOnSignIn(user);
      } catch {
        // retry on next activity if still offline
      }
      return;
    }
    const now = Date.now();
    if (now - this.lastActivityTouchMs < 30_000) return;
    this.lastActivityTouchMs = now;
    try {
      await updateDoc(doc(db, 'users', user.uid), buildActivityHeartbeatPayload(serverTimestamp()));
    } catch {
      // non-fatal
    }
  }
}
