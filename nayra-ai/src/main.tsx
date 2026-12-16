import { createClient, type SupabaseClient, type User as SupabaseUser } from '@supabase/supabase-js';
import {
  auth,
  getFreshIdToken,
  logOut,
  onAuthStateChanged,
  signInWithGoogle,
  testFirestoreConnection,
  type User,
} from './firebase';
import { FirestoreSyncManager, type SyncMutation } from './firestoreSync';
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

export interface NayraCloudBridge {
  getAuthHeaders: () => Promise<Record<string, string>>;
  getUserInfo: () => {
    signedIn: boolean;
    uid: string | null;
    email: string | null;
    displayName: string | null;
    emailVerified: boolean;
  };
  signIn: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  applyMutations: (mutations?: SyncMutation[]) => Promise<void>;
  refreshCloudState: () => Promise<void>;
  onAuthChange: (cb: (info: ReturnType<NayraCloudBridge['getUserInfo']>) => void) => () => void;
  onCloudStatePatch: (cb: (patch: Record<string, unknown>) => void) => () => void;
  onBridgeEvent: (cb: (event: Record<string, unknown>) => void) => () => void;
  reconnectBridge: () => void;
  startLiveVoice: (callbacks: LiveVoiceCallbacks) => Promise<void>;
  stopLiveVoice: () => void;
  isLiveVoiceActive: () => boolean;
  sendLiveText: (text: string) => void;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
}

const syncManager = new FirestoreSyncManager();
const liveVoice = new GeminiLiveVoiceClient();
const bridgeSocket = new BridgeSocketClient();
const supabaseStateListeners = new Set<(patch: Record<string, unknown>) => void>();
const SUPABASE_COLLECTIONS = new Set(['profile','memories','tasks','macros','missions','journal','leads','relay','chatHistory','devices','providers']);
async function syncSupabaseMutations(mutations: SyncMutation[]) {
  if (!supabase || !currentSupabaseUser) return;
  for (const mutation of mutations) {
    if (!SUPABASE_COLLECTIONS.has(mutation.collection)) continue;
    const query = supabase.from('nayra_user_data');
    if (mutation.op === 'delete') {
      const { error } = await query.delete().eq('uid', currentSupabaseUser.id).eq('collection', mutation.collection).eq('item_id', mutation.id);
      if (error) throw error;
    } else {
      const { error } = await query.upsert({ uid: currentSupabaseUser.id, collection: mutation.collection, item_id: mutation.id, data: mutation.data || {}, updated_at: new Date().toISOString() }, { onConflict: 'uid,collection,item_id' });
      if (error) throw error;
    }
  }
}
async function loadSupabaseState() {
  if (!supabase || !currentSupabaseUser) return;
  const { data, error } = await supabase.from('nayra_user_data').select('collection,item_id,data').eq('uid', currentSupabaseUser.id).limit(500);
  if (error) { console.warn('Supabase RLS data sync is not ready:', error.message); return; }
  const patch: Record<string, unknown> = {};
  for (const row of data || []) {
    if (row.collection === 'profile') patch.profile = row.data;
    else if (row.collection === 'providers') {
      patch.providerPrefs = { ...((patch.providerPrefs as Record<string, unknown>) || {}), [row.item_id]: row.data };
    }
    else if (SUPABASE_COLLECTIONS.has(row.collection) && row.collection !== 'providers') {
      const list = (patch[row.collection] as Array<Record<string, unknown>> | undefined) || [];
      list.push({ ...(row.data as Record<string, unknown>), id: row.item_id }); patch[row.collection] = list;
    }
  }
  for (const cb of supabaseStateListeners) { try { cb(patch); } catch {} }
}

const authListeners = new Set<(info: ReturnType<NayraCloudBridge['getUserInfo']>) => void>();
const bridgeListeners = new Set<(event: Record<string, unknown>) => void>();

let currentUser: User | null = auth.currentUser;
let currentSupabaseUser: SupabaseUser | null = null;
const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL as string | undefined;
const supabaseKey = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY as string | undefined;
const supabase: SupabaseClient | null = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

function snapshotUser(u: User | null) {
  if (currentSupabaseUser) return {
    signedIn: Boolean(currentSupabaseUser.email_confirmed_at), uid: currentSupabaseUser.id,
    email: currentSupabaseUser.email || null, displayName: currentSupabaseUser.user_metadata?.full_name || null,
    emailVerified: Boolean(currentSupabaseUser.email_confirmed_at),
  };
  return { signedIn: Boolean(u && u.emailVerified), uid: u?.uid || null, email: u?.email || null, displayName: u?.displayName || null, emailVerified: Boolean(u?.emailVerified) };
}

async function getPreferredToken(): Promise<string> {
  const { data } = await supabase?.auth.getSession() || { data: { session: null } };
  return data.session?.access_token || (await getFreshIdToken()) || '';
}
function resolveApiUrl(url: string): string {
  return typeof window.NAYRA_RESOLVE_URL === 'function'
    ? window.NAYRA_RESOLVE_URL(url)
    : url;
}

async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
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
  async signIn() { await signInWithGoogle(); },
  async signInEmail(email, password) {
    if (!supabase) throw new Error('Supabase Auth is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  },
  async signUpEmail(email, password) {
    if (!supabase) throw new Error('Supabase Auth is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
    const { error } = await supabase.auth.signUp({ email: email.trim(), password });
    if (error) throw error;
  },
  async signOut() {
    syncManager.stop();
    await Promise.all([logOut().catch(() => {}), supabase?.auth.signOut().catch(() => {})]);
    currentSupabaseUser = null;
  },
  async refreshCloudState() { if (currentSupabaseUser) await loadSupabaseState(); },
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
  onCloudStatePatch(cb) {
    const unsub = syncManager.onStatePatch(cb); supabaseStateListeners.add(cb);
    return () => { unsub(); supabaseStateListeners.delete(cb); };
  },
  onBridgeEvent(cb) {
    bridgeListeners.add(cb);
    return () => bridgeListeners.delete(cb);
  },
  reconnectBridge() {
    bridgeSocket.reconnect();
  },
  async startLiveVoice(callbacks) {
    const token = await getPreferredToken();
    await liveVoice.start(token, callbacks);
  },
  stopLiveVoice() {
    liveVoice.stop();
  },
  isLiveVoiceActive() {
    return liveVoice.isActive;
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
    NAYRA_RESOLVE_URL?: (url: string) => string;
    NAYRA_HYPNOSIS?: {
      IDLE_MOODS: typeof IDLE_MOODS;
      computeGoldenBreath: typeof computeGoldenBreath;
      sampleIdleMood: typeof sampleIdleMood;
      advanceTapCombo: typeof advanceTapCombo;
    };
  }
}

window.NAYRA_CLOUD = cloudBridge;
window.NAYRA_HYPNOSIS = {
  IDLE_MOODS,
  computeGoldenBreath,
  sampleIdleMood,
  advanceTapCombo,
};

testFirestoreConnection().catch(() => {});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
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
      await syncManager.start(user.uid);
    } catch {
      // ignore if offline
    }
    bridgeSocket.reconnect();
  } else {
    syncManager.stop();
  }
});

bridgeSocket.connect(getPreferredToken, (ev) => {
  for (const cb of bridgeListeners) {
    try {
      cb(ev);
    } catch {
      // ignore
    }
  }
});

window.dispatchEvent(new CustomEvent('nayra:cloud-ready', { detail: cloudBridge }));

if (supabase) {
  supabase.auth.getSession().then(({ data }) => {
    currentSupabaseUser = data.session?.user || null;
    if (currentSupabaseUser) void loadSupabaseState();
    for (const cb of authListeners) { try { cb(snapshotUser(currentUser)); } catch {} }
  }).catch(() => {});
  supabase.auth.onAuthStateChange((_event, session) => {
    currentSupabaseUser = session?.user || null;
    if (currentSupabaseUser) { syncManager.stop(); bridgeSocket.reconnect(); void loadSupabaseState(); }
    for (const cb of authListeners) { try { cb(snapshotUser(currentUser)); } catch {} }
  });
}
