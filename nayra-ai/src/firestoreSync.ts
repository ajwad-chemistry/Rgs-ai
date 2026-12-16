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

  async ensureParentUserDoc(uid: string, seedProfile?: Record<string, unknown>): Promise<void> {
    if (this.parentEnsured && this.uid === uid) return;
    const userRef = doc(db, 'users', uid);
    try {
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        await setDoc(userRef, {
          ownerId: uid,
          assistantName: String(seedProfile?.assistantName || 'NAYRA').slice(0, 24),
          bossName: String(seedProfile?.bossName || 'Boss').slice(0, 24),
          character: seedProfile?.character || 'nayra',
          personality: seedProfile?.personality || 'girlfriend',
          personalityNames: seedProfile?.personalityNames || { girlfriend: 'AYESHA AI V6', jarvis_pro: 'RASHEED AI', boyfriend: 'ABUBEKER AI' },
          persona: seedProfile?.persona || 'calm',
          mood: seedProfile?.mood || 'happy',
          language: String(seedProfile?.language || 'auto').slice(0, 16),
          voiceName: String(seedProfile?.voiceName || 'Kore').slice(0, 32),
          autoMemory: typeof seedProfile?.autoMemory === 'boolean' ? seedProfile.autoMemory : true,
          drivingMode: typeof seedProfile?.drivingMode === 'boolean' ? seedProfile.drivingMode : false,
          drivingAutoReply: String(seedProfile?.drivingAutoReply || '').slice(0, 200),
          proactiveMode: typeof seedProfile?.proactiveMode === 'boolean' ? seedProfile.proactiveMode : true,
          wakeWordEnabled: typeof seedProfile?.wakeWordEnabled === 'boolean' ? seedProfile.wakeWordEnabled : false,
          customInstructions: String(seedProfile?.customInstructions || '').slice(0, 400),
          primaryProviderId: String(seedProfile?.primaryProviderId || 'gemini').slice(0, 32),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      this.parentEnsured = true;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  }

  async start(uid: string, seedProfile?: Record<string, unknown>) {
    if (this.uid === uid && this.unsubscribers.length > 0) return;
    this.stop();
    this.uid = uid;
    await this.ensureParentUserDoc(uid, seedProfile);
    if (this.uid !== uid) return;

    // 1. User Profile document
    this.unsubscribers.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data();
            this.emit({
              profile: {
                assistantName: d.assistantName,
                bossName: d.bossName,
                character: d.character,
                personality: d.personality,
                personalityNames: d.personalityNames,
                persona: d.persona,
                mood: d.mood,
                language: d.language,
                voiceName: d.voiceName,
                autoMemory: d.autoMemory,
                drivingMode: d.drivingMode,
                drivingAutoReply: d.drivingAutoReply,
                proactiveMode: d.proactiveMode,
                wakeWordEnabled: d.wakeWordEnabled,
                customInstructions: d.customInstructions,
                primaryProviderId: d.primaryProviderId,
              },
            });
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`),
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
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/memories`),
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
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/tasks`),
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
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/missions`),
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
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/journal`),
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
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/leads`),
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
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/relay`),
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
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/devices`),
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
        const ref = doc(db, 'users', uid);
        const d = mut.data || {};
        try {
          await updateDoc(ref, {
            ...(d.assistantName !== undefined ? { assistantName: String(d.assistantName).slice(0, 24) } : {}),
            ...(d.bossName !== undefined ? { bossName: String(d.bossName).slice(0, 24) } : {}),
            ...(d.character !== undefined ? { character: d.character } : {}),
            ...(d.personality !== undefined ? { personality: d.personality } : {}),
            ...(d.personalityNames !== undefined ? { personalityNames: d.personalityNames } : {}),
            ...(d.persona !== undefined ? { persona: d.persona } : {}),
            ...(d.mood !== undefined ? { mood: d.mood } : {}),
            ...(d.language !== undefined ? { language: String(d.language).slice(0, 16) } : {}),
            ...(d.voiceName !== undefined ? { voiceName: String(d.voiceName).slice(0, 32) } : {}),
            ...(d.autoMemory !== undefined ? { autoMemory: Boolean(d.autoMemory) } : {}),
            ...(d.drivingMode !== undefined ? { drivingMode: Boolean(d.drivingMode) } : {}),
            ...(d.drivingAutoReply !== undefined ? { drivingAutoReply: String(d.drivingAutoReply).slice(0, 200) } : {}),
            ...(d.proactiveMode !== undefined ? { proactiveMode: Boolean(d.proactiveMode) } : {}),
            ...(d.wakeWordEnabled !== undefined ? { wakeWordEnabled: Boolean(d.wakeWordEnabled) } : {}),
            ...(d.customInstructions !== undefined ? { customInstructions: String(d.customInstructions).slice(0, 400) } : {}),
            ...(d.primaryProviderId !== undefined ? { primaryProviderId: String(d.primaryProviderId).slice(0, 32) } : {}),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
        }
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
