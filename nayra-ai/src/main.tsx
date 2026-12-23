import './styles/app-core.css';
import './styles/motion-upgrade.css';
import { createClient, type SupabaseClient, type User as SupabaseUser } from '@supabase/supabase-js';
import { getNativeBridge, notifyNativeOrbState, resolveBrowserAuthOrigin } from './bridge/nativeBridge';
import { OrbFxEngine } from './orb/OrbFx';
import {
  FIREBASE_PROJECT_ID,
  SUPER_ADMIN_FIRESTORE_DATABASE_ID,
  auth,
  completeGoogleRedirectSignIn,
  completeGoogleRedirectTokens,
  getGoogleAuthErrorCode,
  getGoogleAuthErrorMessage,
  getFreshIdToken,
  logOut,
  onAuthStateChanged,
  signInWithBrowserCallbackUrl,
  signInWithGoogle,
  signInWithGoogleForBrowserRelay,
  testFirestoreConnection,
  type User,
} from './firebase';
import { FirestoreSyncManager, type SyncMutation } from './firestoreSync';
import { LocalEmbeddedBackend } from './localBackend';
import {
  type AnnouncementItem,
  type InboxMessageItem,
  type ModerationState,
} from './superAdminContract';
import { SuperAdminSyncManager, type ProfileStatsSnapshot } from './superAdminSync';
import {
  BridgeSocketClient,
  GeminiLiveVoiceClient,
  type LiveVoiceCallbacks,
} from './liveVoiceClient';
import {
  IDLE_MOODS,
  advanceTapCombo,
  computeGoldenBreath,
  sampleIdleMood,
} from './hypnosisMath';
import {
  normalizeVoiceRuntimeState,
  VoiceOperationEpoch,
  VOICE_RUNTIME_STATES,
  type VoiceRuntimeState,
} from './voiceRuntime';

export interface NayraCloudBridge {
  getAuthHeaders: () => Promise<Record<string, string>>;
  getUserInfo: () => {
    signedIn: boolean;
    uid: string | null;
    email: string | null;
    displayName: string | null;
    photoURL: string | null;
    emailVerified: boolean;
  };
  getFirebaseConfigInfo: () => { projectId: string; databaseId: string };
  isEmbeddedBackend: () => boolean;
  signIn: () => Promise<{ browserLaunched: boolean }>;
  completeNativeAuthCallback: (callbackUrl: string) => Promise<void>;
  getAuthErrorMessage: (error: unknown) => string;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  applyMutations: (mutations?: SyncMutation[]) => Promise<void>;
  refreshCloudState: () => Promise<void>;
  onAuthChange: (cb: (info: ReturnType<NayraCloudBridge['getUserInfo']>) => void) => () => void;
  onUidProvisioningChange: (cb: (state: UidProvisioningSnapshot) => void) => () => void;
  getUidProvisioningState: () => UidProvisioningSnapshot;
  retryUidProvisioning: () => Promise<UidProvisioningSnapshot>;
  onCloudStatePatch: (cb: (patch: Record<string, unknown>) => void) => () => void;
  onBridgeEvent: (cb: (event: Record<string, unknown>) => void) => () => void;
  getModerationState: () => ModerationState;
  onModerationChange: (cb: (state: ModerationState) => void) => () => void;
  getProfileStats: () => ProfileStatsSnapshot;
  onProfileStatsChange: (cb: (stats: ProfileStatsSnapshot) => void) => () => void;
  getInboxMessages: () => InboxMessageItem[];
  onInboxChange: (cb: (messages: InboxMessageItem[]) => void) => () => void;
  markInboxMessageRead: (messageId: string) => Promise<void>;
  getAnnouncements: () => AnnouncementItem[];
  onAnnouncementsChange: (cb: (items: AnnouncementItem[]) => void) => () => void;
  reconnectBridge: () => void;
  startLiveVoice: (callbacks: LiveVoiceCallbacks) => Promise<void>;
  stopLiveVoice: () => void;
  isLiveVoiceActive: () => boolean;
  setLiveVoiceMuted: (muted: boolean) => void;
  sendLiveText: (text: string) => void;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
}

const syncManager = new FirestoreSyncManager();
const superAdminSync = new SuperAdminSyncManager();
const localBackend = new LocalEmbeddedBackend({
  onActivity: () => {
    void superAdminSync.touchActivity();
  },
});
const liveVoice = new GeminiLiveVoiceClient();
let liveVoiceStartEpoch = 0;
const bridgeSocket = new BridgeSocketClient();
const supabaseStateListeners = new Set<(patch: Record<string, unknown>) => void>();
const SUPABASE_COLLECTIONS = new Set([
  'profile',
  'memories',
  'tasks',
  'macros',
  'missions',
  'journal',
  'leads',
  'relay',
  'chatHistory',
  'devices',
  'providers',
]);

type AyeshaCharacterHandle = import('./ayeshaCharacter').AyeshaCharacterHandle;

function watchAyeshaCharacter(): void {
  const app = document.getElementById('app');
  const canvas = document.getElementById('ayesha-character-canvas');
  if (!app || !(canvas instanceof HTMLCanvasElement)) return;

  // Development-only visual preview: it shows the 3D art but never unlocks or changes Ayesha's personality.
  const visualPreview = import.meta.env.DEV && new URLSearchParams(window.location.search).get('ayeshaPreview') === '1';
  if (visualPreview) app.dataset.ayeshaPreview = 'true';
  let handle: AyeshaCharacterHandle | null = null;
  let loading = false;
  let disposed = false;
  const sync = () => {
    if (disposed) return;
    const active = app.dataset.ayeshaActive === 'true' || visualPreview;
    if (handle) {
      handle.setActive(active);
      return;
    }
    if (!active || loading) return;
    loading = true;
    void import('./ayeshaCharacter')
      .then(({ createAyeshaCharacter }) => {
        loading = false;
        if (disposed || (app.dataset.ayeshaActive !== 'true' && !visualPreview)) return;
        handle = createAyeshaCharacter(canvas);
        handle.setActive(true);
      })
      .catch((error: unknown) => {
        loading = false;
        canvas.parentElement?.classList.add('is-webgl-fallback');
        console.warn('Ayesha character module could not load; using the poster fallback.', error);
      });
  };

  const observer = new MutationObserver(sync);
  observer.observe(app, { attributes: true, attributeFilter: ['data-ayesha-active', 'data-ayesha-preview', 'data-state'] });
  sync();
}

async function syncSupabaseMutations(mutations: SyncMutation[]) {
  if (!supabase || !currentSupabaseUser) return;
  for (const mutation of mutations) {
    if (!SUPABASE_COLLECTIONS.has(mutation.collection)) continue;
    const query = supabase.from('nayra_user_data');
    if (mutation.op === 'delete') {
      const { error } = await query
        .delete()
        .eq('uid', currentSupabaseUser.id)
        .eq('collection', mutation.collection)
        .eq('item_id', mutation.id);
      if (error) throw error;
    } else {
      const { error } = await query.upsert(
        {
          uid: currentSupabaseUser.id,
          collection: mutation.collection,
          item_id: mutation.id,
          data: mutation.data || {},
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'uid,collection,item_id' },
      );
      if (error) throw error;
    }
  }
}

async function loadSupabaseState() {
  if (!supabase || !currentSupabaseUser) return;
  const { data, error } = await supabase
    .from('nayra_user_data')
    .select('collection,item_id,data')
    .eq('uid', currentSupabaseUser.id)
    .limit(500);
  if (error) {
    console.warn('Supabase RLS data sync is not ready:', error.message);
    return;
  }
  const patch: Record<string, unknown> = {};
  for (const row of data || []) {
    if (row.collection === 'profile') patch.profile = row.data;
    else if (row.collection === 'providers') {
      patch.providerPrefs = {
        ...((patch.providerPrefs as Record<string, unknown>) || {}),
        [row.item_id]: row.data,
      };
    } else if (SUPABASE_COLLECTIONS.has(row.collection) && row.collection !== 'providers') {
      const list = (patch[row.collection] as Array<Record<string, unknown>> | undefined) || [];
      list.push({ ...(row.data as Record<string, unknown>), id: row.item_id });
      patch[row.collection] = list;
    }
  }
  for (const cb of supabaseStateListeners) {
    try {
      cb(patch);
    } catch {
      // ignore
    }
  }
}

const authListeners = new Set<(info: ReturnType<NayraCloudBridge['getUserInfo']>) => void>();
const bridgeListeners = new Set<(event: Record<string, unknown>) => void>();

export interface UidProvisioningSnapshot {
  status: 'idle' | 'provisioning' | 'verified' | 'failed' | 'local';
  stage: number;
  message: string;
  auraUid: string | null;
  error: string | null;
}

let uidProvisioningState: UidProvisioningSnapshot = {
  status: 'idle',
  stage: 1,
  message: 'Waiting for Google verification…',
  auraUid: null,
  error: null,
};
const uidListeners = new Set<(state: UidProvisioningSnapshot) => void>();

function emitUidState(next: UidProvisioningSnapshot) {
  uidProvisioningState = next;
  for (const cb of uidListeners) {
    try {
      cb(next);
    } catch {
      // ignore
    }
  }
}

async function runTrustedUidSync(displayName: string | null, photoURL: string | null): Promise<UidProvisioningSnapshot> {
  if (!hasRemoteApiBase()) {
    const localState = localBackend.loadStore();
    const snap: UidProvisioningSnapshot = {
      status: 'local',
      stage: 5,
      message: 'Embedded local mode active (no remote UID server configured).',
      auraUid: localState.profile.auraUid || null,
      error: null,
    };
    emitUidState(snap);
    return snap;
  }

  emitUidState({
    status: 'provisioning',
    stage: 1,
    message: 'Stage 1/5: Verifying Google session…',
    auraUid: null,
    error: null,
  });
  try {
    emitUidState({
      status: 'provisioning',
      stage: 2,
      message: 'Stage 2/5: Validating Firebase ID token…',
      auraUid: null,
      error: null,
    });
    const token = await getPreferredToken();
    if (!token) {
      throw new Error('Verified Firebase token unavailable. Please sign in again.');
    }
    emitUidState({
      status: 'provisioning',
      stage: 3,
      message: 'Stage 3/5: Contacting AURA backend authority…',
      auraUid: null,
      error: null,
    });
    const res = await apiFetch('/api/account/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName, photoURL, touchLogin: true }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      auraUid?: string | null;
      uidProvisioningStatus?: string;
      error?: string;
    };
    emitUidState({
      status: 'provisioning',
      stage: 4,
      message: 'Stage 4/5: Confirming immutable AURA UID…',
      auraUid: data.auraUid || null,
      error: null,
    });
    if (!res.ok || data.uidProvisioningStatus !== 'verified' || !data.auraUid) {
      throw new Error(data.error || 'Trusted backend failed to issue AURA UID.');
    }
    const verified: UidProvisioningSnapshot = {
      status: 'verified',
      stage: 5,
      message: `Stage 5/5: AURA UID verified (${data.auraUid})`,
      auraUid: data.auraUid,
      error: null,
    };
    emitUidState(verified);
    return verified;
  } catch (err) {
    const failed: UidProvisioningSnapshot = {
      status: 'failed',
      stage: 3,
      message: 'Trusted UID provisioning failed.',
      auraUid: null,
      error: err instanceof Error ? err.message : 'Unable to reach backend UID authority.',
    };
    emitUidState(failed);
    return failed;
  }
}

let currentUser: User | null = auth.currentUser;
let currentSupabaseUser: SupabaseUser | null = null;
const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL as string | undefined;
const supabaseKey = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY as string | undefined;
const supabase: SupabaseClient | null =
  supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

function snapshotUser(u: User | null) {
  if (currentSupabaseUser) {
    return {
      signedIn: Boolean(currentSupabaseUser.email_confirmed_at),
      uid: currentSupabaseUser.id,
      email: currentSupabaseUser.email || null,
      displayName: currentSupabaseUser.user_metadata?.full_name || null,
      photoURL: null,
      emailVerified: Boolean(currentSupabaseUser.email_confirmed_at),
    };
  }
  return {
    signedIn: Boolean(u && u.emailVerified),
    uid: u?.uid || null,
    email: u?.email || null,
    displayName: u?.displayName || null,
    photoURL: u?.photoURL || null,
    emailVerified: Boolean(u?.emailVerified),
  };
}

async function getPreferredToken(): Promise<string> {
  const { data } = (await supabase?.auth.getSession()) || { data: { session: null } };
  return data.session?.access_token || (await getFreshIdToken()) || '';
}

function hasRemoteApiBase(): boolean {
  return Boolean(typeof window !== 'undefined' && window.NAYRA_API_BASE && String(window.NAYRA_API_BASE).trim());
}

function resolveApiUrl(url: string): string {
  return typeof window.NAYRA_RESOLVE_URL === 'function' ? window.NAYRA_RESOLVE_URL(url) : url;
}

async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (superAdminSync.getModerationState().blocked && url.includes('/api/assistant/')) {
    return new Response(
      JSON.stringify({ error: 'Account access restricted by Super Admin.' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    );
  }

  // Embedded in-app backend: works standalone inside APK/browser with zero external deploy.
  const isLocalApiPath =
    typeof url === 'string' &&
    (url.startsWith('/api/') || url.startsWith('/admin/'));
  if (!hasRemoteApiBase() && isLocalApiPath) {
    return localBackend.handleRequest(url, init);
  }

  const token = await getPreferredToken();
  const headers = new Headers(init.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(resolveApiUrl(url), { ...init, headers });
}

const cloudBridge: NayraCloudBridge = {
  async getAuthHeaders(): Promise<Record<string, string>> {
    const token = await getPreferredToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  },
  getUserInfo() {
    return snapshotUser(currentUser);
  },
  getFirebaseConfigInfo() {
    return {
      projectId: FIREBASE_PROJECT_ID,
      databaseId: SUPER_ADMIN_FIRESTORE_DATABASE_ID,
    };
  },
  isEmbeddedBackend() {
    return !hasRemoteApiBase();
  },
  async signIn() {
    const nativeBridge = getNativeBridge();
    if (nativeBridge?.startBrowserSignIn) {
      const configuredUrl = resolveBrowserAuthOrigin();
      let browserAuthUrl: URL;
      try {
        browserAuthUrl = new URL(configuredUrl);
      } catch {
        throw Object.assign(
          new Error('An HTTPS App URL is required for secure Android browser sign-in.'),
          { code: 'auth/native-browser-origin-not-configured' },
        );
      }
      if (browserAuthUrl.protocol !== 'https:' || !browserAuthUrl.hostname) {
        throw Object.assign(
          new Error('An HTTPS App URL is required for secure Android browser sign-in.'),
          { code: 'auth/native-browser-origin-not-configured' },
        );
      }
      browserAuthUrl.searchParams.set('native_auth', '1');
      browserAuthUrl.hash = '';
      nativeBridge.startBrowserSignIn(browserAuthUrl.toString());
      return { browserLaunched: true };
    }
    await signInWithGoogle();
    return { browserLaunched: false };
  },
  async completeNativeAuthCallback(callbackUrl) {
    const user = await signInWithBrowserCallbackUrl(callbackUrl);
    if (!user) {
      throw Object.assign(new Error('No Google account was returned by the browser.'), {
        code: 'auth/missing-user',
      });
    }
  },
  getAuthErrorMessage(error) {
    return getGoogleAuthErrorMessage(error);
  },
  async signInEmail(email, password) {
    if (!supabase) {
      throw new Error('Supabase Auth is not configured. Use Google Sign-In.');
    }
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  },
  async signUpEmail(email, password) {
    if (!supabase) {
      throw new Error('Supabase Auth is not configured. Use Google Sign-In.');
    }
    const { error } = await supabase.auth.signUp({ email: email.trim(), password });
    if (error) throw error;
  },
  async signOut() {
    superAdminSync.stopUserSession();
    syncManager.stop();
    await Promise.all([logOut().catch(() => {}), supabase?.auth.signOut().catch(() => {})]);
    currentSupabaseUser = null;
    localBackend.setActiveUserScope(null);
    emitUidState({
      status: 'idle',
      stage: 1,
      message: 'Signed out.',
      auraUid: null,
      error: null,
    });
  },
  async refreshCloudState() {
    if (currentSupabaseUser) await loadSupabaseState();
  },
  async applyMutations(mutations) {
    if (!Array.isArray(mutations) || !mutations.length) return;
    if (currentSupabaseUser && supabase) await syncSupabaseMutations(mutations);
    else await syncManager.applyMutations(mutations);
  },
  onAuthChange(cb) {
    authListeners.add(cb);
    cb(snapshotUser(currentUser));
    return () => authListeners.delete(cb);
  },
  onUidProvisioningChange(cb) {
    uidListeners.add(cb);
    cb(uidProvisioningState);
    return () => uidListeners.delete(cb);
  },
  getUidProvisioningState() {
    return uidProvisioningState;
  },
  async retryUidProvisioning() {
    const info = snapshotUser(currentUser);
    return runTrustedUidSync(info.displayName, info.photoURL);
  },
  onCloudStatePatch(cb) {
    const unsub = syncManager.onStatePatch(cb);
    supabaseStateListeners.add(cb);
    return () => {
      unsub();
      supabaseStateListeners.delete(cb);
    };
  },
  onBridgeEvent(cb) {
    bridgeListeners.add(cb);
    return () => bridgeListeners.delete(cb);
  },
  getModerationState() {
    return superAdminSync.getModerationState();
  },
  onModerationChange(cb) {
    return superAdminSync.onModerationChange(cb);
  },
  getInboxMessages() {
    return superAdminSync.getInboxMessages();
  },
  onInboxChange(cb) {
    return superAdminSync.onInboxChange(cb);
  },
  async markInboxMessageRead(messageId) {
    await superAdminSync.markInboxMessageRead(messageId);
  },
  getAnnouncements() {
    return superAdminSync.getAnnouncements();
  },
  onAnnouncementsChange(cb) {
    return superAdminSync.onAnnouncementsChange(cb);
  },
  getProfileStats() {
    return superAdminSync.getProfileStats();
  },
  onProfileStatsChange(cb) {
    return superAdminSync.onProfileStatsChange(cb);
  },
  reconnectBridge() {
    if (hasRemoteApiBase()) bridgeSocket.reconnect();
  },
  async startLiveVoice(callbacks) {
    const requestEpoch = ++liveVoiceStartEpoch;
    const token = await getPreferredToken();
    if (requestEpoch !== liveVoiceStartEpoch) return;
    await liveVoice.start(token, callbacks);
  },
  stopLiveVoice() {
    liveVoiceStartEpoch++;
    liveVoice.stop();
  },
  isLiveVoiceActive() {
    return liveVoice.isActive;
  },
  setLiveVoiceMuted(muted) {
    liveVoice.setOutputMuted(muted);
  },
  sendLiveText(text) {
    liveVoice.sendText(text);
  },
  apiFetch,
};

declare global {
  interface Window {
    NAYRA_CLOUD?: NayraCloudBridge;
    NAYRA_API_BASE?: string;
    NAYRA_WS_BASE?: string;
    NAYRA_APP_URL?: string;
    NAYRA_BACKEND_READY?: boolean;
    NAYRA_RESOLVE_URL?: (url: string) => string;
    NAYRA_ORB_FX?: OrbFxEngine;
    NAYRA_NOTIFY_ORB_STATE?: (stateId: string) => void;
    NAYRA_VOICE_RUNTIME?: {
      states: typeof VOICE_RUNTIME_STATES;
      normalizeState: (value: unknown) => VoiceRuntimeState | null;
      operations: VoiceOperationEpoch;
    };
    NAYRA_HYPNOSIS?: {
      IDLE_MOODS: typeof IDLE_MOODS;
      computeGoldenBreath: typeof computeGoldenBreath;
      sampleIdleMood: typeof sampleIdleMood;
      advanceTapCombo: typeof advanceTapCombo;
    };
  }
}

const voiceOperations = window.NAYRA_VOICE_RUNTIME?.operations || new VoiceOperationEpoch();
window.NAYRA_VOICE_RUNTIME = {
  states: VOICE_RUNTIME_STATES,
  normalizeState: normalizeVoiceRuntimeState,
  operations: voiceOperations,
};
window.NAYRA_CLOUD = cloudBridge;
window.NAYRA_BACKEND_READY = true;
window.NAYRA_ORB_FX = new OrbFxEngine();
window.NAYRA_NOTIFY_ORB_STATE = notifyNativeOrbState;
window.NAYRA_HYPNOSIS = {
  IDLE_MOODS,
  computeGoldenBreath,
  sampleIdleMood,
  advanceTapCombo,
};

testFirestoreConnection().catch(() => {});

function buildAppAuthCallbackUrl(idToken: string | null, accessToken: string | null): string {
  const params = new URLSearchParams();
  if (idToken) params.set('id_token', idToken);
  if (accessToken) params.set('access_token', accessToken);
  return `auraai://auth-callback#${params.toString()}`;
}

function displayGoogleAuthError(error: unknown): void {
  const code = getGoogleAuthErrorCode(error);
  console.warn('Google sign-in did not complete.', code || 'unknown error');
  const authMsg = document.getElementById('aura-auth-gate-msg');
  if (authMsg) {
    authMsg.style.display = 'block';
    authMsg.textContent = getGoogleAuthErrorMessage(error);
  }
}

async function handleNativeBrowserRelayIfRequested() {
  if (typeof window === 'undefined') return;
  const qs = new URLSearchParams(window.location.search || '');
  if (qs.get('native_auth') !== '1') {
    completeGoogleRedirectSignIn().catch(displayGoogleAuthError);
    return;
  }

  try {
    const redirectTokens = await completeGoogleRedirectTokens();
    if (redirectTokens) {
      if (redirectTokens.idToken || redirectTokens.accessToken) {
        window.location.replace(buildAppAuthCallbackUrl(redirectTokens.idToken, redirectTokens.accessToken));
        return;
      }
      throw Object.assign(new Error('Google returned no OAuth credential.'), {
        code: 'auth/missing-google-credential',
      });
    }

    const relayTokens = await signInWithGoogleForBrowserRelay();
    if (relayTokens.idToken || relayTokens.accessToken) {
      window.location.replace(buildAppAuthCallbackUrl(relayTokens.idToken, relayTokens.accessToken));
    } else if (relayTokens.user) {
      throw Object.assign(new Error('Google returned no OAuth credential.'), {
        code: 'auth/missing-google-credential',
      });
    }
  } catch (err) {
    const code = getGoogleAuthErrorCode(err) || 'auth/google-signin-failed';
    const callbackUrl = new URL('auraai://auth-callback');
    callbackUrl.searchParams.set('error', code);
    callbackUrl.searchParams.set('auth_host', window.location.hostname);
    window.location.replace(callbackUrl.toString());
  }
}

void handleNativeBrowserRelayIfRequested();
superAdminSync.startAnnouncementsListener();

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  localBackend.setActiveUserScope(user && user.emailVerified ? user.uid : null);
  const info = snapshotUser(user);
  for (const cb of authListeners) {
    try {
      cb(info);
    } catch {
      // ignore
    }
  }

  if (user && user.emailVerified) {
    try {
      await superAdminSync.startForUser(user);
    } catch {
      // ignore if offline
    }
    try {
      await syncManager.start(user.uid);
    } catch {
      // ignore if offline
    }
    if (hasRemoteApiBase()) {
      bridgeSocket.reconnect();
    }
    void runTrustedUidSync(user.displayName || null, user.photoURL || null);
  } else {
    superAdminSync.stopUserSession();
    syncManager.stop();
    emitUidState({
      status: 'idle',
      stage: 1,
      message: 'Sign in required.',
      auraUid: null,
      error: null,
    });
  }
});

if (hasRemoteApiBase()) {
  bridgeSocket.connect(getPreferredToken, (ev) => {
    for (const cb of bridgeListeners) {
      try {
        cb(ev);
      } catch {
        // ignore
      }
    }
  });
}

watchAyeshaCharacter();
window.dispatchEvent(new CustomEvent('nayra:cloud-ready', { detail: cloudBridge }));

if (supabase) {
  supabase.auth
    .getSession()
    .then(({ data }) => {
      currentSupabaseUser = data.session?.user || null;
      if (currentSupabaseUser) {
        localBackend.setActiveUserScope(currentSupabaseUser.id);
        void loadSupabaseState();
        void runTrustedUidSync(currentSupabaseUser.user_metadata?.full_name || null, null);
      }
      for (const cb of authListeners) {
        try {
          cb(snapshotUser(currentUser));
        } catch {
          // ignore
        }
      }
    })
    .catch(() => {});
  supabase.auth.onAuthStateChange((_event, session) => {
    currentSupabaseUser = session?.user || null;
    if (currentSupabaseUser) {
      localBackend.setActiveUserScope(currentSupabaseUser.id);
      syncManager.stop();
      if (hasRemoteApiBase()) bridgeSocket.reconnect();
      void loadSupabaseState();
      void runTrustedUidSync(currentSupabaseUser.user_metadata?.full_name || null, null);
    } else if (!currentUser) {
      localBackend.setActiveUserScope(null);
    }
    for (const cb of authListeners) {
      try {
        cb(snapshotUser(currentUser));
      } catch {
        // ignore
      }
    }
  });
}
