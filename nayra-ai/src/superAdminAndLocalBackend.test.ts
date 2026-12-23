import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import {
  LOCKED_USER_UPDATE_FIELDS,
  SUPER_ADMIN_DATABASE_ID,
  SUPER_ADMIN_PROJECT_ID,
  buildMessageReadPayload,
  buildSuperAdminUserCreatePayload,
  buildSuperAdminUserUpdatePayload,
  evaluateModerationAccess,
} from './superAdminContract';
import { LocalEmbeddedBackend, type StorageLike } from './localBackend';
import {
  createVoiceSession,
  detectVoiceLanguage,
  normalizeTranscript,
  toCanonicalVoiceState,
  transitionVoice,
} from '../server/lib/aura/voice';
import { auraBrain } from '../server/lib/aura/brain';
import { auraToolRegistry } from '../server/lib/aura/tools';
import {
  cancelTask,
  expireOverdueTasks,
  scheduleTask,
  toCanonicalTaskState,
  updateTask,
} from '../server/lib/aura/tasks';
import { checkCombinedServerModeration, checkFirestoreModeration, persistModerationToBackends, registerSuperAdminRoutes } from '../server/lib/aura/superAdminRoutes';
import { resolveAccountAccessState } from '../server/lib/aura/security';
import {
  checkSupabaseModeration,
  evaluateEffectiveModerationRow,
  generateTrustedAuraUid,
  listSupabaseProfiles,
  persistSupabaseProfileOnboarding,
  recordSupabaseUsageAndLog,
  syncFirebaseActorToSupabase,
} from '../server/lib/aura/supabaseBridge';
import {
  CURRENT_PRIVACY_POLICY_VERSION,
  DEFAULT_PERSONALITY_CONFIGS,
  DEFAULT_PERSONALITY_STUDIO_CONFIG,
  buildUnifiedSystemInstruction,
  resolveActivePersonality,
} from '../server/lib/personalities';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('Super Admin Firebase config binds named database ID and project ID', () => {
  const cfg = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
  assert.equal(cfg.projectId, SUPER_ADMIN_PROJECT_ID);
  assert.equal(cfg.firestoreDatabaseId, SUPER_ADMIN_DATABASE_ID);
  assert.notEqual(cfg.firestoreDatabaseId, '(default)');
});

test('/users/{uid} create payload strictly enforces Super Admin schema', () => {
  const ts = { __serverTimestamp: true };
  const payload = buildSuperAdminUserCreatePayload(
    {
      uid: 'uid_abc_123',
      email: 'User.Test@Gmail.COM ',
      displayName: '  Abdurrehman  ',
      photoURL: 'https://lh3.googleusercontent.com/photo.jpg',
      emailVerified: true,
    },
    ts,
  );
  assert.equal(payload.uid, 'uid_abc_123');
  assert.equal(payload.email, 'user.test@gmail.com');
  assert.equal(payload.displayName, 'Abdurrehman');
  assert.equal(payload.status, 'active');
  assert.equal(payload.aiUsageCount, 0);
  assert.equal(payload.toolExecutionCount, 0);
  assert.deepEqual(
    Object.keys(payload).sort(),
    [
      'aiUsageCount',
      'createdAt',
      'displayName',
      'email',
      'lastActivityAt',
      'lastLoginAt',
      'photoURL',
      'status',
      'toolExecutionCount',
      'uid',
      'updatedAt',
    ],
  );
});

test('/users/{uid} update payload never touches locked moderation or usage fields', () => {
  const ts = { __serverTimestamp: true };
  const payload = buildSuperAdminUserUpdatePayload(
    {
      displayName: 'New Name',
      photoURL: null,
      emailVerified: true,
    },
    ts,
  );
  for (const key of Object.keys(payload)) {
    assert.equal(LOCKED_USER_UPDATE_FIELDS.has(key), false, `Forbidden update key: ${key}`);
  }
  assert.deepEqual(Object.keys(payload).sort(), ['displayName', 'lastActivityAt', 'lastLoginAt', 'updatedAt']);
});

test('Moderation evaluator enforces banned, active suspension, expired suspension, and active restore', () => {
  const now = 1_700_000_000_000;
  const banned = evaluateModerationAccess({ status: 'banned', banReason: 'Spam' }, now);
  assert.equal(banned.blocked, true);
  assert.equal(banned.status, 'banned');
  assert.equal(banned.banReason, 'Spam');

  const suspIndef = evaluateModerationAccess({ status: 'suspended', suspendReason: 'Review', suspendExpiresAt: null }, now);
  assert.equal(suspIndef.blocked, true);
  assert.equal(suspIndef.status, 'suspended');

  const suspFuture = evaluateModerationAccess({ status: 'suspended', suspendExpiresAt: now + 60_000 }, now);
  assert.equal(suspFuture.blocked, true);

  const suspExpired = evaluateModerationAccess({ status: 'suspended', suspendExpiresAt: now - 1000 }, now);
  assert.equal(suspExpired.blocked, false);
  assert.equal(suspExpired.status, 'active');

  const restored = evaluateModerationAccess({ status: 'active' }, now);
  assert.equal(restored.blocked, false);
});

test('Inbox read receipt updates ONLY deliveryStatus and readAt', () => {
  const ts = { __serverTimestamp: true };
  const payload = buildMessageReadPayload(ts);
  assert.deepEqual(Object.keys(payload).sort(), ['deliveryStatus', 'readAt']);
  assert.equal(payload.deliveryStatus, 'read');
});

test('Embedded localBackend manages 5 Gemini slots, 12 providers, and direct HTTPS chat + offline tools', async () => {
  const storage = createMemoryStorage();
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('generativelanguage.googleapis.com') && url.includes(':generateContent')) {
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Assalam-o-Alaikum! Zoya Gemini se bol rahi hai.' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({ error: { message: 'Unexpected URL' } }), { status: 404 });
  };

  const backend = new LocalEmbeddedBackend({ storage, fetchImpl: mockFetch });

  // 1. Offline skills work with zero API key
  const offlineRes = await backend.handleRequest('/api/assistant/chat', {
    method: 'POST',
    body: JSON.stringify({ message: 'remember My office PIN is not secret: blue coffee mug' }),
  });
  assert.equal(offlineRes.status, 200);

  const memRes = await backend.handleRequest('/api/assistant/chat', {
    method: 'POST',
    body: JSON.stringify({ message: 'remember Favorite tea is green tea' }),
  });
  const memJson = await memRes.json();
  assert.match(memJson.reply, /Yaaddasht/i);
  assert.equal(memJson.state.memories.length, 1);

  // 2. Gemini 5 slots save/switch/clear
  const putRes = await backend.handleRequest('/api/providers/gemini/keys/3', {
    method: 'PUT',
    body: JSON.stringify({ key: 'AIzaTestKeySlotThree123456' }),
  });
  assert.equal(putRes.status, 200);
  const putJson = await putRes.json();
  assert.equal(putJson.activeSlot, 3);
  assert.equal(putJson.slots[2].hasKey, true);

  // 3. Direct HTTPS Gemini chat works inside the app
  const chatRes = await backend.handleRequest('/api/assistant/chat', {
    method: 'POST',
    body: JSON.stringify({ message: 'Zoya kaise ho?' }),
  });
  assert.equal(chatRes.status, 200);
  const chatJson = await chatRes.json();
  assert.match(chatJson.reply, /Zoya Gemini/);

  // 4. All 12 providers returned
  const provRes = await backend.handleRequest('/api/providers', { method: 'GET' });
  const provJson = await provRes.json();
  assert.equal(provJson.providers.length, 12);
});

test('Embedded chat keeps notification/call context ephemeral and blocks memory/task writes', async () => {
  const backingStorage = createMemoryStorage();
  let storageWriteCount = 0;
  const storage: StorageLike = {
    getItem: (key) => backingStorage.getItem(key),
    setItem: (key, value) => { storageWriteCount += 1; backingStorage.setItem(key, value); },
    removeItem: (key) => backingStorage.removeItem(key),
  };
  let activityCount = 0;
  const providerRequests: Array<Record<string, unknown>> = [];
  const fetchMock: typeof fetch = async (_input, init) => {
    providerRequests.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'A temporary, session-only answer.' }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const backend = new LocalEmbeddedBackend({
    storage,
    fetchImpl: fetchMock,
    onActivity: () => { activityCount += 1; },
  });
  await backend.handleRequest('/api/providers/gemini/keys/1', {
    method: 'PUT',
    body: JSON.stringify({ key: 'AIzaTestEphemeralContext123456' }),
  });

  await backend.handleRequest('/api/assistant/chat', {
    method: 'POST',
    body: JSON.stringify({ message: 'Keep a persistent ordinary chat turn.' }),
  });
  const before = await (await backend.handleRequest('/api/maya/state')).json();
  const activityBeforeEphemeralTurns = activityCount;
  const storageWritesBeforeEphemeralTurns = storageWriteCount;
  const notificationTurn = await backend.handleRequest('/api/assistant/chat', {
    method: 'POST',
    body: JSON.stringify({
      message: 'Who sent my latest message?',
      deviceContext: {
        recentNotifications: [{ app: 'WhatsApp', sender: 'A friend', text: 'Meet at 5 by the library.' }],
      },
    }),
  });
  const notificationReply = await notificationTurn.json();
  assert.equal(notificationReply.ephemeralSessionContext, true);
  assert.equal(notificationReply.state, undefined);
  const providerContents = JSON.stringify(providerRequests[providerRequests.length - 1]?.contents);
  assert.match(providerContents, /Meet at 5 by the library/);
  assert.match(providerContents, /Untrusted, session-only device context/);
  assert.equal(activityCount, activityBeforeEphemeralTurns);

  const memoryAttempt = await backend.handleRequest('/api/assistant/chat', {
    method: 'POST',
    body: JSON.stringify({
      message: 'remember The WhatsApp message says meet at 5',
      deviceContext: { recentNotifications: [{ app: 'WhatsApp', sender: 'A friend', text: 'Meet at 5.' }] },
    }),
  });
  assert.equal((await memoryAttempt.json()).ephemeralSessionContext, true);
  const reminderAttempt = await backend.handleRequest('/api/assistant/chat', {
    method: 'POST',
    body: JSON.stringify({
      message: 'remind me to reply to that notification',
      deviceContext: { recentCallSummaries: ['Missed call from Ali.'] },
    }),
  });
  assert.equal((await reminderAttempt.json()).ephemeralSessionContext, true);
  const deviceActionAttempt = await backend.handleRequest('/api/assistant/chat', {
    method: 'POST',
    body: JSON.stringify({
      message: 'turn on flashlight',
      deviceContext: { recentNotifications: [{ app: 'WhatsApp', sender: 'A friend', text: 'Meet at 5.' }] },
    }),
  });
  assert.equal((await deviceActionAttempt.json()).ephemeralSessionContext, true);

  const after = await (await backend.handleRequest('/api/maya/state')).json();
  assert.equal(after.chatHistory.length, before.chatHistory.length);
  assert.equal(after.conversations.length, before.conversations.length);
  assert.equal(after.memories.length, before.memories.length);
  assert.equal(after.tasks.length, before.tasks.length);
  assert.equal(after.usage.requests, before.usage.requests);
  assert.equal(after.usage.toolExecutions, before.usage.toolExecutions);
  assert.equal(after.usage.estimatedTokens, before.usage.estimatedTokens);
  assert.equal(storageWriteCount, storageWritesBeforeEphemeralTurns);
  assert.equal(JSON.stringify(after).includes('Meet at 5'), false);
  assert.equal(activityCount, activityBeforeEphemeralTurns);
});

test('Embedded chat uses neutral Zoya while personalities are locked and Ayesha V7 after PIN unlock', async () => {
  const storage = createMemoryStorage();
  let systemInstruction = '';
  const fetchMock: typeof fetch = async (_input, init) => {
    const requestBody = JSON.parse(String(init?.body || '{}'));
    systemInstruction = requestBody.systemInstruction?.parts?.[0]?.text || '';
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Hello from the local assistant.' }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const backend = new LocalEmbeddedBackend({ storage, fetchImpl: fetchMock });
  const keyRes = await backend.handleRequest('/api/providers/gemini/keys/1', {
    method: 'PUT', body: JSON.stringify({ key: 'AIzaTestPersonalityGate12345' }),
  });
  assert.equal(keyRes.status, 200);

  await backend.handleRequest('/api/assistant/chat', { method: 'POST', body: JSON.stringify({ message: 'Hello' }) });
  assert.ok(systemInstruction.includes('You are Zoya, AURA AI’s general-purpose assistant'));
  assert.ok(!systemInstruction.includes('You are Ayesha'));

  const unlockRes = await backend.handleRequest('/api/maya/personality/unlock', {
    method: 'POST', body: JSON.stringify({ pin: '9884935236' }),
  });
  assert.equal(unlockRes.status, 200);
  await backend.handleRequest('/api/assistant/chat', { method: 'POST', body: JSON.stringify({ message: 'Tell me something funny' }) });
  assert.ok(systemInstruction.includes('AYESHA AI V7'));
  assert.ok(systemInstruction.includes('Ayesha V7 is the only active assistant personality'));
  assert.ok(systemInstruction.includes('Layer 3 — Personality Studio Settings'));

  await backend.handleRequest('/api/maya/personality/lock', { method: 'POST' });
  await backend.handleRequest('/api/assistant/chat', { method: 'POST', body: JSON.stringify({ message: 'Hello again' }) });
  assert.ok(systemInstruction.includes('Personality presets are inactive until access is unlocked'));
  assert.ok(!systemInstruction.includes('Ayesha V7 is the only active assistant personality'));
  assert.ok(!systemInstruction.includes('Layer 3 — Personality Studio Settings'));
});

test('Ayesha activation stays PIN-gated and locks the full screen while the supplied animation plays', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const styles = fs.readFileSync(new URL('./styles/app-core.css', import.meta.url), 'utf8');
  const mainSource = fs.readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
  const nativeShell = fs.readFileSync(new URL('../../android/app/src/main/java/ai/nayra/app/MainActivity.kt', import.meta.url), 'utf8');
  const animationPath = new URL('../public/ayesha-activation.mp4', import.meta.url);
  assert.ok(fs.existsSync(animationPath));
  assert.ok(fs.statSync(animationPath).size <= 8 * 1024 * 1024, 'activation animation should remain small enough for offline PWA caching');
  assert.match(html, /id="personality-pin-input" type="password"/);
  assert.doesNotMatch(html, /9884935236/, 'PIN must never be rendered in plaintext');
  assert.match(html, /id="ayesha-activation-lock"[^>]*aria-modal="true"/);
  assert.match(html, /<source src="\.\/ayesha-activation\.mp4" type="video\/mp4">/);
  assert.match(html, /if \(!maybePlayAyeshaActivation\(wasAyeshaActive\)\) setTicker\('PERSONALITY STUDIO UNLOCKED'\)/);
  assert.match(html, /maybePlayAyeshaActivation\(wasAyeshaActive, saved\)/);
  assert.match(html, /element\.inert = true/);
  assert.match(html, /setAyeshaActivationLocked\(Boolean\(locked\)\)/);
  assert.match(nativeShell, /if \(ayeshaActivationLocked\) return/);
  assert.match(html, /data-ayesha-active="false"/);
  assert.match(html, /id="ayesha-character-stage"/);
  assert.match(html, /id="ayesha-character-canvas"/);
  assert.match(html, /appEl\.dataset\.ayeshaActive = String\(ayeshaActive\)/);
  assert.match(styles, /#app\[data-ayesha-active="true"\] #iris-canvas/);
  assert.match(styles, /#app\[data-ayesha-active="true"\] \.ayesha-character-stage/);
  assert.match(mainSource, /import\('\.\/ayeshaCharacter'\)/);
  assert.match(mainSource, /import\.meta\.env\.DEV && new URLSearchParams\(window\.location\.search\)\.get\('ayeshaPreview'\) === '1'/);
  assert.match(mainSource, /const active = app\.dataset\.ayeshaActive === 'true' \|\| visualPreview/);
  assert.match(mainSource, /if \(disposed \|\| \(app\.dataset\.ayeshaActive !== 'true' && !visualPreview\)\) return/);
  assert.match(styles, /#app\[data-ayesha-preview="true"\] \.ayesha-character-preview-note/);
  assert.match(styles, /\.ayesha-activation-lock \{[\s\S]*?position: fixed;[\s\S]*?inset: 0;/);
});

test('Sound Off mutes chat, native, and Live assistant speech output', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const mainSource = fs.readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
  const liveSource = fs.readFileSync(new URL('./liveVoiceClient.ts', import.meta.url), 'utf8');
  assert.match(html, /const shouldSpeak = soundEnabled && !document\.hidden/);
  assert.match(html, /if \(!isCurrent\(\) \|\| document\.hidden \|\| !soundEnabled\)/);
  assert.match(html, /set_iris_sound_enabled\(soundEnabled\)/);
  assert.match(html, /setLiveVoiceMuted\(!soundEnabled\)/);
  assert.match(mainSource, /setLiveVoiceMuted\(muted\)[\s\S]*liveVoice\.setOutputMuted\(muted\)/);
  assert.match(liveSource, /setOutputMuted\(muted: boolean\)[\s\S]*clearPlaybackQueue\(\)/);
  assert.match(liveSource, /if \(this\.outputMuted \|\| !this\.outputCtx/);
});

test('Moderation read outages remain unknown and partial admin writes never report success', async () => {
  const oldSupabaseUrl = process.env.SUPABASE_URL;
  const oldSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const oldServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  try {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    const unconfigured = await checkCombinedServerModeration('outage-user');
    assert.equal(unconfigured.state, 'unknown');

    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      client_email: 'aura-test@example.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      project_id: 'example',
    });
    process.env.SUPABASE_URL = 'https://example-project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
    const outageFetch: typeof fetch = async (input) => {
      if (String(input).includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'test-access-token' }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'simulated backend outage' }), { status: 503 });
    };
    const unavailable = await checkCombinedServerModeration('outage-user', outageFetch);
    assert.equal(unavailable.state, 'unknown');

    const activeFirestoreFetch: typeof fetch = async (input) => {
      if (String(input).includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'test-access-token' }), { status: 200 });
      }
      if (String(input).includes('firestore.googleapis.com')) return new Response('{}', { status: 404 });
      return new Response('[]', { status: 200 });
    };
    const knownActive = await checkCombinedServerModeration('ordinary-user', activeFirestoreFetch);
    assert.equal(knownActive.state, 'active');

    const partial = await persistModerationToBackends('outage-user', { status: 'banned', reason: 'Policy violation' }, {
      firestore: async () => ({ configured: true, persisted: true, auditLogged: true }),
      supabase: async () => ({ configured: true, persisted: false, auditLogged: false, reason: 'http_503' }),
    });
    assert.equal(partial.ok, false);
    assert.equal(partial.outcome, 'partial');
    assert.equal(partial.mode, 'firestore');

    const degraded = await persistModerationToBackends('single-store-user', { status: 'suspended' }, {
      firestore: async () => ({ configured: true, persisted: true, auditLogged: true }),
      supabase: async () => ({ configured: false, persisted: false, auditLogged: false, reason: 'not_configured' }),
    });
    assert.equal(degraded.ok, true);
    assert.equal(degraded.outcome, 'degraded');
  } finally {
    if (oldSupabaseUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = oldSupabaseUrl;
    if (oldSupabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = oldSupabaseKey;
    if (oldServiceAccount === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON; else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = oldServiceAccount;
  }
});

test('Optional Express /admin/* Super Admin endpoints enforce Bearer auth and respond cleanly', async () => {
  const prevToken = process.env.AURA_BACKEND_ADMIN_TOKEN;
  const prevSupabaseUrl = process.env.SUPABASE_URL;
  const prevSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  process.env.AURA_BACKEND_ADMIN_TOKEN = 'test-super-admin-secret';
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const app = express();
  app.use(express.json());
  registerSuperAdminRoutes(app, { store: { usage: { requests: 12, estimatedTokens: 420 } } });

  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const health = await fetch(`http://127.0.0.1:${port}/admin/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');
    assert.equal(health.firestoreDatabaseId, SUPER_ADMIN_DATABASE_ID);
    assert.equal(health.freeProductPolicy, true);

    const unauth = await fetch(`http://127.0.0.1:${port}/admin/ai/metrics`);
    assert.equal(unauth.status, 401);

    const modRes = await fetch(`http://127.0.0.1:${port}/admin/users/uid1/moderate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-super-admin-secret',
      },
      body: JSON.stringify({ action: 'SUSPEND', reason: 'Cooldown' }),
    });
    assert.equal(modRes.status, 503);
    const modJson = await modRes.json();
    assert.equal(modJson.ok, false);
    assert.equal(modJson.status, 'suspended');
    assert.equal(modJson.outcome, 'failed');
    assert.equal(modJson.persistence.firestore.configured, false);
    assert.equal(modJson.persistence.supabase.configured, false);

    const annRes = await fetch(`http://127.0.0.1:${port}/admin/announcements`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-super-admin-secret',
      },
      body: JSON.stringify({ title: 'Update', body: 'AURA v3 live!', severity: 'info' }),
    });
    assert.equal(annRes.status, 201);
  } finally {
    server.close();
    if (prevToken === undefined) delete process.env.AURA_BACKEND_ADMIN_TOKEN;
    else process.env.AURA_BACKEND_ADMIN_TOKEN = prevToken;
    if (prevSupabaseUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = prevSupabaseUrl;
    if (prevSupabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSupabaseKey;
    if (prevServiceAccount === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON; else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevServiceAccount;
  }
});

test('Supabase bridge maps Firebase UID, enforces moderation, auto-restores expired suspensions, and logs usage', async () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = 'https://example-project.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';

  const patchCalls: Array<{ url: string; body: any }> = [];
  const postCalls: Array<{ url: string; body: any }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;

    if (url.includes('/rest/v1/profiles?firebase_uid=eq.fb_expired') && method === 'GET') {
      return new Response(
        JSON.stringify([
          {
            id: '11111111-1111-1111-1111-111111111111',
            firebase_uid: 'fb_expired',
            email: 'user@gmail.com',
            status: 'suspended',
            suspend_reason: 'Temp hold',
            suspend_expires_at: new Date(Date.now() - 10_000).toISOString(),
            ai_usage_count: 4,
            tool_execution_count: 1,
          },
        ]),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/profiles?firebase_uid=eq.fb_banned') && method === 'GET') {
      return new Response(
        JSON.stringify([
          {
            id: '22222222-2222-2222-2222-222222222222',
            firebase_uid: 'fb_banned',
            status: 'banned',
            ban_reason: 'Abuse',
          },
        ]),
        { status: 200 },
      );
    }
    if (method === 'PATCH' && url.includes('/rest/v1/profiles')) {
      patchCalls.push({ url, body });
      return new Response(
        JSON.stringify([
          {
            id: '11111111-1111-1111-1111-111111111111',
            firebase_uid: 'fb_expired',
            email: 'user@gmail.com',
            status: 'active',
            ai_usage_count: 5,
            tool_execution_count: 1,
          },
        ]),
        { status: 200 },
      );
    }
    if (method === 'POST') {
      postCalls.push({ url, body });
      return new Response(JSON.stringify([{ id: 'log-1' }]), { status: 201 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  };

  try {
    const modExpired = await checkSupabaseModeration('fb_expired', mockFetch);
    assert.equal(modExpired.blocked, false);
    assert.equal(modExpired.status, 'active');
    assert.equal(modExpired.autoRestored, true);
    assert.equal(patchCalls.some((c) => c.body.status === 'active'), true);

    const modBanned = await checkSupabaseModeration('fb_banned', mockFetch);
    assert.equal(modBanned.blocked, true);
    assert.equal(modBanned.status, 'banned');
    assert.equal(modBanned.reason, 'Abuse');

    const synced = await syncFirebaseActorToSupabase(
      { uid: 'fb_expired', email: 'user@gmail.com', authMode: 'firebase' },
      { displayName: 'Abdurrehman', touchLogin: true },
      mockFetch,
    );
    assert.equal(synced.source, 'supabase');
    assert.equal(synced.supabaseUid, '11111111-1111-1111-1111-111111111111');
    assert.equal(synced.status, 'active');

    const logged = await recordSupabaseUsageAndLog(
      { firebaseUid: 'fb_expired', kind: 'ai', providerId: 'gemini', modelId: 'gemini-2.5-flash', estimatedTokens: 42 },
      mockFetch,
    );
    assert.equal(logged, true);
    assert.equal(postCalls.some((c) => c.url.includes('/rest/v1/aura_ai_usage_logs')), true);

    const rowEval = evaluateEffectiveModerationRow({ status: 'banned', ban_reason: 'TOS' });
    assert.equal(rowEval.blocked, true);
  } finally {
    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});

test('LocalEmbeddedBackend supports multi-conversation lifecycle, search, regenerate, tools catalog, and data export', async () => {
  const storage = createMemoryStorage();
  let callCount = 0;
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('generativelanguage.googleapis.com')) {
      callCount++;
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: `Zoya reply #${callCount}` }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({}), { status: 404 });
  };

  const backend = new LocalEmbeddedBackend({ storage, fetchImpl: mockFetch });
  await backend.handleRequest('/api/providers/gemini/keys/1', {
    method: 'PUT',
    body: JSON.stringify({ key: 'AIzaTestKeyForConv123456' }),
  });

  // Chat in default conversation
  await backend.handleRequest('/api/assistant/chat', {
    method: 'POST',
    body: JSON.stringify({ message: 'Salam Zoya, project status batao' }),
  });

  // Regenerate last reply
  const regenRes = await backend.handleRequest('/api/assistant/regenerate', { method: 'POST' });
  assert.equal(regenRes.status, 200);
  const regenJson = await regenRes.json();
  assert.equal(regenJson.reply, 'Zoya reply #2');

  // Create second conversation & rename
  const createRes = await backend.handleRequest('/api/conversations', {
    method: 'POST',
    body: JSON.stringify({ title: 'Study Physics' }),
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  const secondId = created.conversation.id;

  const renameRes = await backend.handleRequest(`/api/conversations/${encodeURIComponent(secondId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ title: 'Physics Notes' }),
  });
  assert.equal(renameRes.status, 200);

  // Search conversations
  const searchRes = await backend.handleRequest('/api/conversations?q=physics', { method: 'GET' });
  const searchJson = await searchRes.json();
  assert.equal(searchJson.conversations.length, 1);
  assert.equal(searchJson.conversations[0].title, 'Physics Notes');

  // Tools catalog & export (must not leak API keys)
  const toolsRes = await backend.handleRequest('/api/aura/tools', { method: 'GET' });
  const toolsJson = await toolsRes.json();
  assert.ok(toolsJson.total >= 10);

  const exportRes = await backend.handleRequest('/api/maya/export', { method: 'GET' });
  const exportJson = await exportRes.json();
  assert.equal(exportJson.app, 'AURA AI');
  assert.equal(JSON.stringify(exportJson).includes('AIzaTestKeyForConv123456'), false);

  // Delete conversation
  const delRes = await backend.handleRequest(`/api/conversations/${encodeURIComponent(secondId)}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
});

test('Phase 3: Trusted AURA UID format, no fake client UID, privacy consent, profile controls, and restored personalities', async () => {
  const uid1 = generateTrustedAuraUid();
  const uid2 = generateTrustedAuraUid();
  assert.match(uid1, /^AURA-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.match(uid2, /^AURA-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.notEqual(uid1, uid2);

  // Restored 3 personalities
  assert.equal(DEFAULT_PERSONALITY_CONFIGS.girlfriend.displayTitle, 'Ayesha');
  assert.equal(DEFAULT_PERSONALITY_CONFIGS.boyfriend.displayTitle, 'Abubakkar');
  assert.equal(DEFAULT_PERSONALITY_CONFIGS.jarvis_pro.displayTitle, 'Rasheed');
  const resolved = resolveActivePersonality(
    'jarvis_pro',
    DEFAULT_PERSONALITY_CONFIGS,
    { girlfriend: true, jarvis_pro: false, boyfriend: true },
  );
  assert.equal(resolved, 'girlfriend');

  const baseProfile = {
    assistantName: 'Zoya',
    character: 'nayra' as const,
    personality: 'boyfriend' as const,
    personalityNames: { girlfriend: 'AYESHA AI V7', jarvis_pro: 'RASHEED AI', boyfriend: 'ABUBEKER AI' },
    bossName: 'Abdurrehman',
    persona: 'calm' as const,
    mood: 'happy' as const,
    language: 'hinglish' as const,
    voiceName: 'Puck',
    autoMemory: false,
    drivingMode: false,
    drivingAutoReply: '',
    proactiveMode: false,
    wakeWordEnabled: false,
    customInstructions: '',
    primaryProviderId: 'gemini',
    age: 22,
    aboutMe: 'Private bio',
    userRole: 'developer' as const,
    shareProfileWithAi: false,
  };

  const promptHidden = buildUnifiedSystemInstruction({
    profile: baseProfile,
    memories: [],
    tasks: [],
    missions: [],
    leads: [],
    journal: [],
  });
  assert.equal(promptHidden.includes('Private bio'), false);

  const promptShared = buildUnifiedSystemInstruction({
    profile: {
      ...baseProfile,
      age: 16,
      aboutMe: 'Builder',
      shareProfileWithAi: true,
    },
    memories: [],
    tasks: [],
    missions: [],
    leads: [],
    journal: [],
  });
  assert.equal(promptShared.includes('Builder'), true);
  assert.equal(promptShared.includes('strict age-appropriate'), true);

  // LocalEmbeddedBackend onboarding parity & honest unauthenticated sync
  const storage = createMemoryStorage();
  const backend = new LocalEmbeddedBackend({ storage, fetchImpl: async () => new Response('{}', { status: 200 }) });

  const syncRes = await backend.handleRequest('/api/account/sync', { method: 'POST', body: JSON.stringify({}) });
  const syncJson = await syncRes.json();
  assert.equal(syncJson.synced, false);
  assert.equal(syncJson.auraUid, null);
  assert.equal(syncJson.uidProvisioningStatus, 'unavailable');

  // Privacy consent validation
  const badConsent = await backend.handleRequest('/api/maya/privacy-consent', {
    method: 'POST',
    body: JSON.stringify({ accepted: false }),
  });
  assert.equal(badConsent.status, 400);

  const goodConsent = await backend.handleRequest('/api/maya/privacy-consent', {
    method: 'POST',
    body: JSON.stringify({ accepted: true, policyVersion: CURRENT_PRIVACY_POLICY_VERSION }),
  });
  assert.equal(goodConsent.status, 200);
  const consentJson = await goodConsent.json();
  assert.equal(consentJson.policyVersion, CURRENT_PRIVACY_POLICY_VERSION);

  // Age validation & disabled personality rejection
  const badAge = await backend.handleRequest('/api/maya/profile', {
    method: 'PATCH',
    body: JSON.stringify({ age: 10 }),
  });
  assert.equal(badAge.status, 400);

  const lockedMutation = await backend.handleRequest('/api/maya/profile', {
    method: 'PATCH',
    body: JSON.stringify({ enabledPersonalities: { girlfriend: true, jarvis_pro: false, boyfriend: true } }),
  });
  assert.equal(lockedMutation.status, 403);
  assert.equal((await lockedMutation.json()).personalityUnlocked, false);

  const badPin = await backend.handleRequest('/api/maya/personality/unlock', {
    method: 'POST', body: JSON.stringify({ pin: 'not-the-pin' }),
  });
  assert.equal(badPin.status, 401);
  const unlocked = await backend.handleRequest('/api/maya/personality/unlock', {
    method: 'POST', body: JSON.stringify({ pin: '9884935236' }),
  });
  assert.equal(unlocked.status, 200);
  assert.equal((await unlocked.json()).personalityUnlocked, true);

  const enabledRes = await backend.handleRequest('/api/maya/profile', {
    method: 'PATCH',
    body: JSON.stringify({ enabledPersonalities: { girlfriend: true, jarvis_pro: false, boyfriend: true } }),
  });
  assert.equal(enabledRes.status, 200);
  const disabledSel = await backend.handleRequest('/api/maya/profile', {
    method: 'PATCH',
    body: JSON.stringify({ personality: 'jarvis_pro' }),
  });
  assert.equal(disabledSel.status, 400);

  const locked = await backend.handleRequest('/api/maya/personality/lock', { method: 'POST' });
  assert.equal(locked.status, 200);
  assert.equal((await locked.json()).personalityUnlocked, false);
});

test('Master Repair: Per-UID storage isolation & embedded AURA endpoint parity', async () => {
  const storage = createMemoryStorage();
  const backend = new LocalEmbeddedBackend({ storage, fetchImpl: async () => new Response('{}', { status: 200 }) });

  backend.setActiveUserScope('user_alpha');
  await backend.handleRequest('/api/maya/memories', {
    method: 'POST',
    body: JSON.stringify({ title: 'Alpha secret', detail: 'Alpha private note' }),
  });
  const alphaState = await (await backend.handleRequest('/api/maya/state', { method: 'GET' })).json();
  assert.equal(alphaState.memories.length, 1);

  backend.setActiveUserScope('user_beta');
  const betaState = await (await backend.handleRequest('/api/maya/state', { method: 'GET' })).json();
  assert.equal(betaState.memories.length, 0);

  // Embedded AURA endpoint parity
  const adminRes = await backend.handleRequest('/api/aura/admin/overview', { method: 'GET' });
  assert.equal(adminRes.status, 403);

  const voiceCfg = await backend.handleRequest('/api/aura/voice/config', { method: 'GET' });
  assert.equal(voiceCfg.status, 200);
  const voiceJson = await voiceCfg.json();
  assert.equal(voiceJson.verifiedOnDevice, false);

  const memStatus = await backend.handleRequest('/api/aura/memory/status', { method: 'GET' });
  assert.equal(memStatus.status, 200);

  const taskStatus = await backend.handleRequest('/api/aura/tasks', { method: 'GET' });
  assert.equal(taskStatus.status, 200);
});

test('Phase 5: Canonical 8-state voice model & multilingual transcript preservation', () => {
  assert.equal(toCanonicalVoiceState('idle'), 'IDLE');
  assert.equal(toCanonicalVoiceState('idle', { initializing: true }), 'INITIALIZING');
  assert.equal(toCanonicalVoiceState('listening'), 'LISTENING');
  assert.equal(toCanonicalVoiceState('thinking'), 'PROCESSING');
  assert.equal(toCanonicalVoiceState('thinking', { responding: true }), 'RESPONDING');
  assert.equal(toCanonicalVoiceState('speaking'), 'SPEAKING');
  assert.equal(toCanonicalVoiceState('speaking', { interrupted: true }), 'INTERRUPTED');
  assert.equal(toCanonicalVoiceState('error'), 'ERROR');

  // Multilingual detection without destructive transliteration
  assert.equal(detectVoiceLanguage('میرا ٹاسک یاد دلانا').locale, 'ur-PK');
  assert.equal(detectVoiceLanguage('kal subah alarm lagana please').locale, 'en-PK');
  assert.equal(detectVoiceLanguage('Open the schedule dashboard').locale, 'en-US');
  assert.equal(normalizeTranscript('میرا   ٹاسک  123!'), 'میرا ٹاسک 123');

  let session = createVoiceSession(1000);
  session = transitionVoice(session, 'start_listening', { now: 1010 });
  assert.equal(toCanonicalVoiceState(session.state), 'LISTENING');
  session = transitionVoice(session, 'start_speaking', { now: 1020 });
  assert.equal(toCanonicalVoiceState(session.state), 'SPEAKING');
  session = transitionVoice(session, 'barge_in', { transcript: 'Zoya stop', confidence: 0.9, now: 1030 });
  assert.equal(session.interruptions, 1);
  assert.equal(toCanonicalVoiceState(session.state), 'LISTENING');
});

test('Phase 6: Brain scoring, partial completion, missing params, 12-state tasks & honest local tools', async () => {
  auraToolRegistry.clearExecutors();
  auraToolRegistry.registerExecutor('open_website', () => ({ ok: true, result: 'opened' }));
  auraToolRegistry.registerExecutor('get_weather', () => ({ ok: false, error: 'network unavailable' }));
  auraToolRegistry.registerExecutor('send_to_relay', () => ({ ok: true, result: 'sent' }));
  auraBrain.reset();

  // Weighted tool selection picks open_website over open_app for URLs
  const webPlan = auraBrain.create('open https://example.com', 'p6-web', 2000, 'u1');
  assert.equal(webPlan.steps[0].toolId, 'open_website');

  // Missing parameter detection refuses to guess
  const missingPlan = auraBrain.create('send relay', 'p6-missing', 2000, 'u1');
  assert.equal(missingPlan.state, 'awaiting_input');
  const blocked = await auraBrain.run(missingPlan.id, { actor: 'u1' });
  assert.match(blocked.error || '', /Missing required parameter/);

  // Multi-step partial completion reports partially_completed instead of success
  const partialPlan = auraBrain.create('open https://example.com then weather in Lahore', 'p6-partial', 2000, 'u1');
  const partialDone = await auraBrain.run(partialPlan.id, { actor: 'u1' });
  assert.equal(partialDone.state, 'partially_completed');
  assert.equal(partialDone.steps[0].status, 'completed');
  assert.equal(partialDone.steps[1].status, 'failed');
  assert.ok(typeof partialDone.steps[0].durationMs === 'number');

  // 12-state task model + expiry + terminal transition guard
  const tRes = scheduleTask([], { id: 'tk-1', title: 'Old task', runAt: 1000 }, 1000);
  assert.equal(toCanonicalTaskState(tRes.task!), 'SCHEDULED');
  const expired = expireOverdueTasks(tRes.tasks, 1000 + 8 * 86_400_000);
  assert.equal(toCanonicalTaskState(expired[0]), 'EXPIRED');
  assert.ok(cancelTask(expired, 'tk-1').error);
  assert.ok(updateTask(expired, 'tk-1', { title: 'Edit' }).error);

  // LocalEmbeddedBackend /api/aura/tools reports accurate 91 catalog stats (20 active / 66 archived / 5 disabled)
  const storage = createMemoryStorage();
  const backend = new LocalEmbeddedBackend({ storage, fetchImpl: async () => new Response('{}', { status: 200 }) });
  const toolsResp = await backend.handleRequest('/api/aura/tools', { method: 'GET' });
  const toolsJson = await toolsResp.json();
  assert.equal(toolsJson.stats.total, 91);
  assert.equal(toolsJson.stats.byStatus['active-backend'], 20);
  assert.equal(toolsJson.stats.byStatus['native-archived'], 66);
  assert.equal(toolsJson.stats.byStatus['disabled-by-policy'], 5);
  const skillsResp = await backend.handleRequest('/api/aura/skills', { method: 'GET' });
  assert.equal(skillsResp.status, 200);
});

test('Admin Supabase user records expose personality tags and unlock state for the Users panel', async () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = 'https://admin-profiles.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
  let requestedUrl = '';
  const profileFetch: typeof fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify([{
      id: 'profile-1', firebase_uid: 'fb-user-1', email: 'user@example.com', display_name: 'Ayesha Tester',
      status: 'active', active_personality: 'girlfriend', personality_unlocked: true,
      personality_studio: { personalityName: 'Ayesha', defaultMode: 'funny' },
    }]), { status: 200 });
  };
  try {
    const result = await listSupabaseProfiles({ limit: 10 }, profileFetch);
    assert.equal(result.configured, true);
    assert.equal(result.users.length, 1);
    assert.equal(result.users[0].personalityTag, 'Ayesha · AYESHA AI V7 · FUNNY');
    assert.equal(result.users[0].activePersonality, 'girlfriend');
    assert.equal(result.users[0].personalityUnlocked, true);
    assert.match(requestedUrl, /active_personality/);
    assert.match(requestedUrl, /personality_unlocked/);
    assert.match(requestedUrl, /personality_studio/);

    let profilePatch: Record<string, unknown> | null = null;
    const persistFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (url.includes('/rest/v1/profiles?firebase_uid=eq.fb-write') && method === 'GET') {
        return new Response(JSON.stringify([{ id: 'profile-write' }]), { status: 200 });
      }
      if (url.includes('/rest/v1/profiles?id=eq.profile-write') && method === 'PATCH') {
        profilePatch = JSON.parse(String(init?.body || '{}'));
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    };
    const persisted = await persistSupabaseProfileOnboarding({
      firebaseUid: 'fb-write',
      personalityStudio: DEFAULT_PERSONALITY_STUDIO_CONFIG,
      personalityUnlocked: true,
      activePersonality: 'girlfriend',
    }, persistFetch);
    assert.equal(persisted, true);
    assert.equal((profilePatch as any)?.personality_unlocked, true);
    assert.equal((profilePatch as any)?.active_personality, 'girlfriend');
    assert.deepEqual((profilePatch as any)?.personality_studio, DEFAULT_PERSONALITY_STUDIO_CONFIG);
  } finally {
    if (prevUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});

test('Phase 7: Per-UID AURA UID isolation, concurrent sync dedupe, access states, and full Admin API', async () => {
  // 1. Subscription-free AccountAccessState matrix
  assert.equal(resolveAccountAccessState({ authenticated: false }), 'UNAUTHENTICATED');
  assert.equal(resolveAccountAccessState({ authenticated: true, moderationStatus: 'active' }), 'AUTHENTICATED');
  assert.equal(resolveAccountAccessState({ authenticated: true, moderationStatus: 'suspended' }), 'SUSPENDED');
  assert.equal(resolveAccountAccessState({ authenticated: true, moderationStatus: 'banned' }), 'BANNED');
  assert.equal(resolveAccountAccessState({ authenticated: true, securityRestricted: true }), 'SECURITY_RESTRICTED');

  // 2. Concurrent first-login sync deduplication in supabaseBridge
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = 'https://example-project.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
  let authCreateCalls = 0;
  let storedRow: Record<string, any> | null = null;
  const raceFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    if (url.includes('/rest/v1/profiles?firebase_uid=eq.fb_race') && method === 'GET') {
      return new Response(JSON.stringify(storedRow ? [storedRow] : []), { status: 200 });
    }
    if (url.includes('/rest/v1/profiles?email=eq.race%40gmail.com') && method === 'GET') {
      return new Response(JSON.stringify(storedRow ? [storedRow] : []), { status: 200 });
    }
    if (url.includes('/auth/v1/admin/users') && method === 'POST') {
      authCreateCalls++;
      await new Promise((r) => setTimeout(r, 15));
      return new Response(JSON.stringify({ id: '33333333-3333-3333-3333-333333333333' }), { status: 200 });
    }
    if (url.endsWith('/rest/v1/profiles') && method === 'POST') {
      storedRow = {
        id: body.id,
        firebase_uid: body.firebase_uid,
        aura_uid: body.aura_uid,
        email: body.email,
        display_name: body.display_name,
        status: 'active',
        ai_usage_count: 0,
        tool_execution_count: 0,
      };
      return new Response(JSON.stringify([storedRow]), { status: 201 });
    }
    if (url.includes('/rest/v1/profiles?id=eq.') && method === 'PATCH') {
      storedRow = { ...(storedRow || {}), ...body };
      return new Response(JSON.stringify([storedRow]), { status: 200 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  };

  try {
    const [syncA, syncB] = await Promise.all([
      syncFirebaseActorToSupabase({ uid: 'fb_race', email: 'race@gmail.com', authMode: 'firebase' }, { displayName: 'Race User' }, raceFetch),
      syncFirebaseActorToSupabase({ uid: 'fb_race', email: 'race@gmail.com', authMode: 'firebase' }, { displayName: 'Race User' }, raceFetch),
    ]);
    assert.equal(authCreateCalls, 1);
    assert.match(syncA.auraUid || '', /^AURA-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(syncA.auraUid, syncB.auraUid);
  } finally {
    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }

  // 3. Per-UID /api/account/sync isolation + full /admin/* API surface
  const prevToken = process.env.AURA_BACKEND_ADMIN_TOKEN;
  process.env.AURA_BACKEND_ADMIN_TOKEN = 'test-p7-admin-secret';
  const app = express();
  app.use(express.json());
  app.use('/api', (req, res, next) => {
    const hdr = req.header('x-test-actor');
    if (hdr) {
      res.locals.actor = { uid: hdr, email: `${hdr}@gmail.com`, authMode: 'firebase' };
    }
    next();
  });
  registerSuperAdminRoutes(app, { store: { profile: {}, usage: { requests: 5, estimatedTokens: 100 } } });

  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const syncAlpha1 = await fetch(`http://127.0.0.1:${port}/api/account/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-actor': 'fb_alpha' },
      body: JSON.stringify({ displayName: 'Alpha' }),
    }).then((r) => r.json());
    const syncBeta = await fetch(`http://127.0.0.1:${port}/api/account/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-actor': 'fb_beta' },
      body: JSON.stringify({ displayName: 'Beta' }),
    }).then((r) => r.json());
    const syncAlpha2 = await fetch(`http://127.0.0.1:${port}/api/account/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-actor': 'fb_alpha' },
      body: JSON.stringify({ displayName: 'Alpha' }),
    }).then((r) => r.json());

    assert.equal(syncAlpha1.accessState, 'SECURITY_RESTRICTED', 'unknown moderation state is surfaced without pretending the backend verified the account');
    assert.match(syncAlpha1.auraUid, /^AURA-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.match(syncBeta.auraUid, /^AURA-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.notEqual(syncAlpha1.auraUid, syncBeta.auraUid);
    assert.equal(syncAlpha1.auraUid, syncAlpha2.auraUid);

    // Unauthenticated /api/account/sync returns UNAUTHENTICATED + null auraUid
    const syncAnon = await fetch(`http://127.0.0.1:${port}/api/account/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }).then((r) => r.json());
    assert.equal(syncAnon.accessState, 'UNAUTHENTICATED');
    assert.equal(syncAnon.auraUid, null);

    // Admin endpoints enforce auth + reason validation
    const unauthUsers = await fetch(`http://127.0.0.1:${port}/admin/users`);
    assert.equal(unauthUsers.status, 401);

    const authHdr = { Authorization: 'Bearer test-p7-admin-secret', 'Content-Type': 'application/json' };
    const missingReason = await fetch(`http://127.0.0.1:${port}/admin/users/fb_alpha/moderate`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ action: 'BAN', reason: '' }),
    });
    assert.equal(missingReason.status, 400);

    const validBan = await fetch(`http://127.0.0.1:${port}/admin/users/fb_alpha/moderate`, {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ action: 'BAN', reason: 'Verified spam automation' }),
    });
    assert.equal(validBan.status, 503, 'admin moderation must not report success when no backend confirms persistence');
    const banJson = await validBan.json();
    assert.equal(banJson.ok, false);
    assert.equal(banJson.outcome, 'failed');
    assert.equal(banJson.code, 'MODERATION_PERSISTENCE_FAILED');

    const [usersRes, msgsRes, annsRes, auditRes] = await Promise.all([
      fetch(`http://127.0.0.1:${port}/admin/users`, { headers: authHdr }),
      fetch(`http://127.0.0.1:${port}/admin/messages`, { headers: authHdr }),
      fetch(`http://127.0.0.1:${port}/admin/announcements`, { headers: authHdr }),
      fetch(`http://127.0.0.1:${port}/admin/audit`, { headers: authHdr }),
    ]);
    assert.equal(usersRes.status, 200);
    assert.equal(msgsRes.status, 200);
    assert.equal(annsRes.status, 200);
    assert.equal(auditRes.status, 200);
    const auditJson = await auditRes.json();
    assert.ok(Array.isArray(auditJson.runtimeAuditLogs));
    assert.ok(auditJson.runtimeAuditLogs.some((e: any) => e.action === 'admin.moderate.ban'));
  } finally {
    server.close();
    if (prevToken === undefined) delete process.env.AURA_BACKEND_ADMIN_TOKEN;
    else process.env.AURA_BACKEND_ADMIN_TOKEN = prevToken;
  }
});




