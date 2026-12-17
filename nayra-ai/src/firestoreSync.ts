import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { buildSuperAdminUserCreatePayload } from './superAdminContract';

export interface SyncMutation {
  collection:
    | 'profile'
    | 'memories'
    | 'tasks'
    | 'macros'
    | 'missions'
    | 'journal'
    | 'leads'
    | 'relay'
    | 'chatHistory'
    | 'devices'
    | 'providers';
  op: 'upsert' | 'delete';
  id: string;
  data?: Record<string, unknown>;
}

export interface CloudStateListener {
  (patch: Record<string, unknown>): void;
}

function sanitizeDocId(id: string): string {
  const clean = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return clean || `doc-${Date.now().toString(36)}`;
}

function timestampToMs(val: unknown): number {
  if (typeof val === 'number') return val;
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export class FirestoreSyncManager {
  private uid: string | null = null;
  private unsubscribers: Unsubscribe[] = [];
  private listeners = new Set<CloudStateListener>();
  private parentEnsured = false;

  onStatePatch(cb: CloudStateListener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(patch: Record<string, unknown>) {
    for (const cb of this.listeners) {
      try {
        cb(patch);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  stop() {
    for (const unsub of this.unsubscribers) {
      try {
        unsub();
      } catch {
        // ignore unsubscribe error
      }
    }
    this.unsubscribers = [];
    this.uid = null;
    this.parentEnsured = false;
  }

  async ensureParentUserDoc(uid: string, _seedProfile?: Record<string, unknown>): Promise<void> {
    if (this.parentEnsured && this.uid === uid) return;
    const user = auth.currentUser;
    if (!user || user.uid !== uid || !user.emailVerified || !user.email) return;
    const userRef = doc(db, 'users', uid);
    try {
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        await setDoc(
          userRef,
          buildSuperAdminUserCreatePayload(
            {
              uid: user.uid,
              email: user.email,
              displayName: user.displayName,
              photoURL: user.photoURL,
              emailVerified: user.emailVerified,
            },
            serverTimestamp(),
          ),
        );
      }
      this.parentEnsured = true;
    } catch (err) {
      console.warn(`ensureParentUserDoc(${uid}) skipped:`, err instanceof Error ? err.message : err);
    }
  }

  async start(uid: string, seedProfile?: Record<string, unknown>) {
    if (this.uid === uid && this.unsubscribers.length > 0) return;
    this.stop();
    this.uid = uid;
    await this.ensureParentUserDoc(uid, seedProfile);
    if (this.uid !== uid) return;

    // 1. User Profile document (Super Admin schema; do not overwrite local Zoya prefs with undefined fields)
    this.unsubscribers.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data();
            this.emit({
              superAdminUser: {
                uid: d.uid,
                email: d.email,
                displayName: d.displayName,
                status: d.status,
              },
            });
          }
        },
        (err) => console.warn(`users/${uid} read skipped:`, err instanceof Error ? err.message : err),
      ),
    );

    // 2. Memories (bounded query scoped by ownerId to satisfy security rules without composite index)
    this.unsubscribers.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'memories'), where('ownerId', '==', uid), limit(50)),
        (snap) => {
          const memories = snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                title: data.title,
                detail: data.detail,
                category: data.category,
                source: data.source,
                key: data.key,
                createdAt: timestampToMs(data.createdAt),
                updatedAt: timestampToMs(data.updatedAt),
              };
            })
            .sort((a, b) => b.updatedAt - a.updatedAt);
          if (memories.length > 0) this.emit({ memories });
        },
        (err) => console.warn(`users/${uid}/memories listener skipped:`, err instanceof Error ? err.message : err),
      ),
    );

    // 3. Tasks
    this.unsubscribers.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'tasks'), where('ownerId', '==', uid), limit(50)),
        (snap) => {
          const tasks = snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                title: data.title,
                dueAt: Number(data.dueAt) || Date.now(),
                kind: data.kind,
                status: data.status,
                createdAt: timestampToMs(data.createdAt),
                updatedAt: timestampToMs(data.updatedAt),
              };
            })
            .sort((a, b) => b.updatedAt - a.updatedAt);
          if (tasks.length > 0) this.emit({ tasks });
        },
        (err) => console.warn(`users/${uid}/tasks listener skipped:`, err instanceof Error ? err.message : err),
      ),
    );

    // 4. Missions
    this.unsubscribers.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'missions'), where('ownerId', '==', uid), limit(20)),
        (snap) => {
          const missions = snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                goal: data.goal,
                status: data.status,
                steps: Array.isArray(data.steps) ? data.steps : [],
                currentStep: Number(data.currentStep) || 0,
                result: data.result || '',
                createdAt: timestampToMs(data.createdAt),
                updatedAt: timestampToMs(data.updatedAt),
              };
            })
            .sort((a, b) => b.updatedAt - a.updatedAt);
          if (missions.length > 0) this.emit({ missions });
        },
        (err) => console.warn(`users/${uid}/missions listener skipped:`, err instanceof Error ? err.message : err),
      ),
    );

    // 5. Journal
    this.unsubscribers.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'journal'), where('ownerId', '==', uid), limit(30)),
        (snap) => {
          const journal = snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                entry: data.entry,
                mood: data.mood,
                createdAt: timestampToMs(data.createdAt),
              };
            })
            .sort((a, b) => b.createdAt - a.createdAt);
          if (journal.length > 0) this.emit({ journal });
        },
        (err) => console.warn(`users/${uid}/journal listener skipped:`, err instanceof Error ? err.message : err),
      ),
    );

    // 6. Leads
    this.unsubscribers.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'leads'), where('ownerId', '==', uid), limit(50)),
        (snap) => {
          const leads = snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                name: data.name,
                contact: data.contact || '',
                stage: data.stage || 'new',
                notes: data.notes || '',
                updatedAt: timestampToMs(data.updatedAt),
              };
            })
            .sort((a, b) => b.updatedAt - a.updatedAt);
          if (leads.length > 0) this.emit({ leads });
        },
        (err) => console.warn(`users/${uid}/leads listener skipped:`, err instanceof Error ? err.message : err),
      ),
    );

    // 7. Relay
    this.unsubscribers.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'relay'), where('ownerId', '==', uid), limit(30)),
        (snap) => {
          const relay = snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                label: data.label,
                content: data.content,
                kind: data.kind,
                createdAt: timestampToMs(data.createdAt),
              };
            })
            .sort((a, b) => b.createdAt - a.createdAt);
          if (relay.length > 0) this.emit({ relay });
        },
        (err) => console.warn(`users/${uid}/relay listener skipped:`, err instanceof Error ? err.message : err),
      ),
    );

    // 8. Paired Devices
    this.unsubscribers.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'devices'), where('ownerId', '==', uid), limit(20)),
        (snap) => {
          const devices = snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                deviceName: data.deviceName,
                platform: data.platform,
                online: Boolean(data.online),
                capabilities: Array.isArray(data.capabilities) ? data.capabilities : [],
                lastSeenAt: timestampToMs(data.lastSeenAt),
                createdAt: timestampToMs(data.createdAt),
                updatedAt: timestampToMs(data.updatedAt),
              };
            })
            .sort((a, b) => b.updatedAt - a.updatedAt);
          if (devices.length > 0) this.emit({ devices });
        },
        (err) => console.warn(`users/${uid}/devices listener skipped:`, err instanceof Error ? err.message : err),
      ),
    );
  }

  async applyMutations(mutations: SyncMutation[]): Promise<void> {
    const user = auth.currentUser;
    if (!user || !user.emailVerified || !mutations.length) return;
    const uid = user.uid;
    await this.ensureParentUserDoc(uid);

    for (const mut of mutations) {
      const docId = sanitizeDocId(mut.id);
      if (mut.collection === 'profile') {
        // Zoya UI preferences stay in local in-app storage; /users/{uid} is reserved
        // for the strict Super Admin schema (never write shadow fields there).
        continue;
      }

      const targetPath = `users/${uid}/${mut.collection}/${docId}`;
      const docRef = doc(db, 'users', uid, mut.collection, docId);

      if (mut.op === 'delete') {
        try {
          await deleteDoc(docRef);
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, targetPath);
        }
        continue;
      }

      const d = mut.data || {};
      try {
        if (mut.collection === 'journal' || mut.collection === 'relay' || mut.collection === 'chatHistory') {
          const existing = await getDoc(docRef);
          if (!existing.exists()) {
            if (mut.collection === 'journal') {
              await setDoc(docRef, {
                ownerId: uid,
                entry: String(d.entry || '').slice(0, 800),
                mood: String(d.mood || 'calm').slice(0, 32),
                createdAt: serverTimestamp(),
              });
            } else if (mut.collection === 'relay') {
              await setDoc(docRef, {
                ownerId: uid,
                label: String(d.label || 'Relay').slice(0, 60),
                content: String(d.content || '').slice(0, 2000),
                kind: d.kind === 'url' || d.kind === 'code' ? d.kind : 'text',
                createdAt: serverTimestamp(),
              });
            } else {
              await setDoc(docRef, {
                ownerId: uid,
                role: d.role === 'model' ? 'model' : 'user',
                text: String(d.text || '').slice(0, 4000),
                provider: String(d.provider || '').slice(0, 40),
                model: String(d.model || '').slice(0, 120),
                createdAt: serverTimestamp(),
              });
            }
          }
          continue;
        }

        const existing = await getDoc(docRef);
        if (mut.collection === 'memories') {
          if (existing.exists()) {
            await updateDoc(docRef, {
              title: String(d.title || 'Memory').slice(0, 80),
              detail: String(d.detail || '').slice(0, 400),
              category: d.category || 'note',
              source: d.source || 'manual',
              key: String(d.key || '').slice(0, 80),
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(docRef, {
              ownerId: uid,
              title: String(d.title || 'Memory').slice(0, 80),
              detail: String(d.detail || '').slice(0, 400),
              category: d.category || 'note',
              source: d.source || 'manual',
              key: String(d.key || '').slice(0, 80),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } else if (mut.collection === 'tasks') {
          if (existing.exists()) {
            await updateDoc(docRef, {
              title: String(d.title || 'Task').slice(0, 140),
              dueAt: Number(d.dueAt) || Date.now() + 60_000,
              status: d.status === 'done' ? 'done' : 'pending',
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(docRef, {
              ownerId: uid,
              title: String(d.title || 'Task').slice(0, 140),
              dueAt: Number(d.dueAt) || Date.now() + 60_000,
              kind: d.kind || 'reminder',
              status: d.status === 'done' ? 'done' : 'pending',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } else if (mut.collection === 'leads') {
          if (existing.exists()) {
            await updateDoc(docRef, {
              contact: String(d.contact || '').slice(0, 80),
              stage: d.stage || 'new',
              notes: String(d.notes || '').slice(0, 300),
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(docRef, {
              ownerId: uid,
              name: String(d.name || 'Lead').slice(0, 80),
              contact: String(d.contact || '').slice(0, 80),
              stage: d.stage || 'new',
              notes: String(d.notes || '').slice(0, 300),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } else if (mut.collection === 'providers') {
          if (existing.exists()) {
            await updateDoc(docRef, {
              enabled: Boolean(d.enabled),
              model: String(d.model || '').slice(0, 120),
              priority: Math.max(0, Math.min(20, Math.round(Number(d.priority) || 1))),
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(docRef, {
              ownerId: uid,
              providerId: docId,
              enabled: Boolean(d.enabled),
              model: String(d.model || '').slice(0, 120),
              priority: Math.max(0, Math.min(20, Math.round(Number(d.priority) || 1))),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } else if (mut.collection === 'missions') {
          if (existing.exists()) {
            if (existing.data()?.status === 'running') {
              await updateDoc(docRef, {
                status: d.status || 'completed',
                steps: Array.isArray(d.steps) ? d.steps.slice(0, 10) : [],
                currentStep: Math.max(0, Math.min(10, Math.round(Number(d.currentStep) || 0))),
                result: String(d.result || '').slice(0, 2000),
                updatedAt: serverTimestamp(),
              });
            }
          } else {
            await setDoc(docRef, {
              ownerId: uid,
              goal: String(d.goal || 'Mission').slice(0, 220),
              status: d.status || 'running',
              steps: Array.isArray(d.steps) ? d.steps.slice(0, 10) : [],
              currentStep: Math.max(0, Math.min(10, Math.round(Number(d.currentStep) || 1))),
              result: String(d.result || '').slice(0, 2000),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } else if (mut.collection === 'macros') {
          if (!existing.exists()) {
            await setDoc(docRef, {
              ownerId: uid,
              name: String(d.name || 'Macro').slice(0, 48),
              command: String(d.command || '').slice(0, 300),
              steps: Array.isArray(d.steps) ? d.steps.slice(0, 10) : ['Voice Directive'],
              builtin: Boolean(d.builtin),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, targetPath);
      }
    }
  }
}
