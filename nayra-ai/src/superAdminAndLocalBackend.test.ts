import test from 'node:test';
import assert from 'node:assert/strict';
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
import { registerSuperAdminRoutes } from '../server/lib/aura/superAdminRoutes';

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

test('Optional Express /admin/* Super Admin endpoints enforce Bearer auth and respond cleanly', async () => {
  const prevToken = process.env.AURA_BACKEND_ADMIN_TOKEN;
  process.env.AURA_BACKEND_ADMIN_TOKEN = 'test-super-admin-secret';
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
    assert.equal(modRes.status, 200);
    const modJson = await modRes.json();
    assert.equal(modJson.status, 'suspended');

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
  }
});
