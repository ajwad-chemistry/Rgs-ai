import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Behavior } from '@google/genai';
import {
  AI_PROVIDERS,
  ProviderKeyVault,
  buildProviderOrder,
  encryptSecret,
  decryptSecret,
  maskApiKey,
  routeChatWithFailover,
} from './providers';
import { containsSensitiveSecret, extractAutoMemories } from './memoryExtractor';
import {
  SUPPORTED_LANGUAGES,
  DEFAULT_PERSONALITY_STUDIO_CONFIG,
  SUPPORTED_PERSONALITIES,
  buildUnifiedSystemInstruction,
  getPersonalityTag,
  sanitizePersonalityNames,
  sanitizePersonalityStudioConfig,
  verifyPersonalityPin,
} from './personalities';
import {
  ANDROID_BRIDGE_TOOL_NAMES,
  isRemovedSocialOrCallLink,
  fetchWeatherForecast,
  getUnifiedToolDeclarations,
} from './toolsAndWeb';
import { PairingManager, signDeviceToken, verifyDeviceToken, resolveActorFromRequest } from './authAndBridge';

test('provider catalog covers Gemini, requested vendors, and server-configured custom APIs', () => {
  assert.equal(AI_PROVIDERS.length, 12);
  const ids = new Set(AI_PROVIDERS.map((p) => p.id));
  for (const expected of [
    'gemini',
    'groq',
    'cerebras',
    'openrouter',
    'nvidia',
    'github',
    'sambanova',
    'mistral',
    'deepseek',
    'openai',
    'claude',
    'custom',
  ]) {
    assert.ok(ids.has(expected), `missing provider ${expected}`);
  }
});

test('AES-256-GCM encryption, ProviderKeyVault storage, and maskApiKey work safely', () => {
  const blob = encryptSecret('sk-test-1234567890abcd');
  assert.notEqual(blob.data, 'sk-test-1234567890abcd');
  assert.equal(decryptSecret(blob), 'sk-test-1234567890abcd');
  assert.equal(maskApiKey('sk-test-1234567890abcd'), 'sk-t••••abcd');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nayra-vault-'));
  const vault = new ProviderKeyVault(tmpDir);
  assert.throws(() => vault.setKey('u1', 'gemini', 'x'), /server-managed GEMINI_API_KEY/);

  vault.setKey('u1', 'groq', 'Bearer gsk_secret_token_9988');
  assert.equal(vault.getKey('u1', 'groq'), 'gsk_secret_token_9988');
  assert.equal(vault.hasUserKey('u1', 'groq'), true);

  const reloaded = new ProviderKeyVault(tmpDir);
  assert.equal(reloaded.getKey('u1', 'groq'), 'gsk_secret_token_9988');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Gemini user vault keeps five independently selectable encrypted slots', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nayra-gemini-slots-'));
  const vault = new ProviderKeyVault(tmpDir);
  vault.setGeminiSlot('u-slot', 1, 'AIza-slot-one-secret');
  vault.setGeminiSlot('u-slot', 5, 'AIza-slot-five-secret');
  assert.equal(vault.getGeminiSlots('u-slot').length, 5);
  assert.equal(vault.getGeminiSlot('u-slot', 5), 'AIza-slot-five-secret');
  assert.equal(vault.getKey('u-slot', 'gemini', 5), 'AIza-slot-five-secret');
  assert.equal(vault.getGeminiSlots('u-slot')[4].maskedKey.includes('AIza-slot-five-secret'), false);
  assert.throws(() => vault.setGeminiSlot('u-slot', 6, 'bad'), /between 1 and 5/);
  vault.clearGeminiSlot('u-slot', 5);
  assert.equal(vault.getGeminiSlot('u-slot', 5), '');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('local-preview provider secrets are not readable by authenticated users and production rejects anonymous requests', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nayra-isolation-'));
  const vault = new ProviderKeyVault(tmpDir);
  const saved = process.env.OPENAI_API_KEY; delete process.env.OPENAI_API_KEY;
  vault.setKey('local-preview', 'openai', 'sk-preview-secret-1234');
  assert.equal(vault.getKey('another-user', 'openai'), '');
  assert.equal(vault.getKey('local-preview', 'openai'), 'sk-preview-secret-1234');
  const priorMode = process.env.NODE_ENV;
  delete process.env.NODE_ENV;
  assert.equal((await resolveActorFromRequest({ headers: {}, url: '/api/meta' }, '')).authMode, 'local_preview');
  process.env.NODE_ENV = 'production';
  await assert.rejects(resolveActorFromRequest({ headers: {}, url: '/api/meta' }, ''), /Authentication is required/);
  if (priorMode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = priorMode;
  if (saved === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = saved;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('routeChatWithFailover promotes primary and fails over on HTTP 429', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nayra-failover-'));
  const vault = new ProviderKeyVault(tmpDir);
  vault.setKey('u1', 'groq', 'gsk_primary_123456');
  vault.setKey('u1', 'openrouter', 'or_backup_123456');

  const prefs = Object.fromEntries(
    AI_PROVIDERS.map((p, idx) => [
      p.id,
      { providerId: p.id, enabled: p.id === 'groq' || p.id === 'openrouter', model: p.defaultModel, priority: idx + 1 },
    ]),
  );

  const ordered = buildProviderOrder('groq', prefs);
  assert.equal(ordered[0].meta.id, 'groq');

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('api.groq.com')) {
      return new Response('rate limit exceeded', { status: 429 });
    }
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'Backup OpenRouter online!' } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const result = await routeChatWithFailover({
    uid: 'u1',
    vault,
    primaryProviderId: 'groq',
    prefs,
    messages: [{ role: 'user', content: 'Hello' }],
    fetchImpl: mockFetch,
  });

  assert.equal(result.providerId, 'openrouter');
  assert.equal(result.text, 'Backup OpenRouter online!');
  assert.equal(result.attempts.length, 2);
  assert.equal(result.attempts[0].ok, false);
  assert.equal(result.attempts[1].ok, true);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('extractAutoMemories learns English/Hinglish facts and blocks sensitive secrets', () => {
  assert.equal(containsSensitiveSecret('My OTP is 492102'), true);
  assert.deepEqual(extractAutoMemories('My name is Aarav and my OTP is 884422'), []);

  const facts = extractAutoMemories(
    'Mera naam Aarav hai, I live in Bengaluru, Rahul is my brother, and my favorite song is Kesariya.',
  );
  const keys = new Set(facts.map((f) => f.key));
  assert.ok(keys.has('user_name'));
  assert.ok(keys.has('user_location'));
  assert.ok(keys.has('relation_rahul'));
  assert.ok(keys.has('favorite_song'));
});

test('three fixed personalities retain all six languages and compose their system instructions', () => {
  assert.equal(SUPPORTED_PERSONALITIES.length, 3);
  assert.deepEqual(SUPPORTED_PERSONALITIES.map((p) => p.id), ['girlfriend', 'jarvis_pro', 'boyfriend']);
  assert.equal(SUPPORTED_LANGUAGES.length, 15);

  const instruction = buildUnifiedSystemInstruction({
    profile: {
      assistantName: 'NAYRA',
      character: 'nayra',
      personality: 'jarvis_pro',
      personalityNames: { girlfriend: 'AYESHA AI V7', jarvis_pro: 'RASHEED AI', boyfriend: 'ABUBEKER AI' },
      voiceName: 'Kore',
      bossName: 'Aarav',
      persona: 'calm',
      mood: 'happy',
      language: 'hinglish',
      autoMemory: true,
      drivingMode: false,
      drivingAutoReply: 'Busy driving',
      proactiveMode: true,
      wakeWordEnabled: false,
      customInstructions: 'Always verify bridge telemetry first.',
      primaryProviderId: 'gemini',
      personalityUnlocked: true,
    },
    memories: [{ category: 'personal', title: 'City', detail: 'Bengaluru' }],
    tasks: [],
    missions: [],
    leads: [],
    journal: [],
    pairedDevices: [{ deviceName: 'Pixel 9', platform: 'android', online: true }],
  });

  assert.ok(instruction.includes('You are RASHEED AI'));
  assert.ok(instruction.includes('Outsmart'));
  assert.ok(instruction.includes('CONVERSATION INTELLIGENCE V6'));
  const voiceContext = buildUnifiedSystemInstruction({ profile: { assistantName: 'ignored', character: 'nayra', personality: 'girlfriend', personalityNames: { girlfriend: 'Ayesha', jarvis_pro: 'Rasheed', boyfriend: 'Abubeker' }, voiceName: 'Kore', bossName: 'Boss', persona: 'friendly', mood: 'happy', language: 'auto', autoMemory: true, drivingMode: false, drivingAutoReply: '', proactiveMode: false, wakeWordEnabled: false, customInstructions: '', primaryProviderId: 'gemini', personalityUnlocked: true }, memories: [], conversationHistory: [{ role: 'user', text: 'I prefer short Roman Urdu answers.' }, { role: 'model', text: 'Samajh gaya.' }], tasks: [], missions: [], leads: [], journal: [] });
  assert.ok(voiceContext.includes('Recent conversation context'));
  assert.ok(voiceContext.includes('I prefer short Roman Urdu answers.'));
  assert.ok(instruction.includes('Hinglish'));
  assert.ok(instruction.includes('Pixel 9 (android)'));
  const ayesha = buildUnifiedSystemInstruction({ profile: { assistantName: 'ignored', character: 'nayra', personality: 'girlfriend', personalityNames: { girlfriend: 'Ayesha custom', jarvis_pro: 'Rasheed custom', boyfriend: 'Abubeker custom' }, voiceName: 'Kore', bossName: 'Boss', persona: 'witty', mood: 'happy', language: 'auto', autoMemory: true, drivingMode: false, drivingAutoReply: '', proactiveMode: false, wakeWordEnabled: false, customInstructions: '', primaryProviderId: 'gemini', personalityUnlocked: true }, memories: [], tasks: [], missions: [], leads: [], journal: [] });
  assert.ok(ayesha.includes('You are Ayesha custom'));
  for (const mode of ['NORMAL', 'FUNNY', 'SAVAGE', 'DRAMA', 'SERIOUS', 'STUDY']) assert.ok(ayesha.includes(mode));
  const bub = buildUnifiedSystemInstruction({ profile: { assistantName: 'ignored', character: 'nayra', personality: 'boyfriend', personalityNames: { girlfriend: 'Ayesha', jarvis_pro: 'Rasheed', boyfriend: 'Bub custom' }, voiceName: 'Kore', bossName: 'Boss', persona: 'friendly', mood: 'happy', language: 'auto', autoMemory: true, drivingMode: false, drivingAutoReply: '', proactiveMode: false, wakeWordEnabled: false, customInstructions: '', primaryProviderId: 'gemini', personalityUnlocked: true }, memories: [], tasks: [], missions: [], leads: [], journal: [] });
  assert.ok(bub.includes('You are Bub custom'));
});

test('Ayesha Personality Studio defaults, PIN verification, tags, and sanitization are bounded', () => {
  assert.equal(DEFAULT_PERSONALITY_STUDIO_CONFIG.personalityVersion, '7.0');
  assert.equal(DEFAULT_PERSONALITY_STUDIO_CONFIG.humorIntensity, 65);
  assert.equal(DEFAULT_PERSONALITY_STUDIO_CONFIG.dramaIntensity, 45);
  assert.equal(DEFAULT_PERSONALITY_STUDIO_CONFIG.explanationDetail, 55);
  assert.equal(DEFAULT_PERSONALITY_STUDIO_CONFIG.emojiFrequency, 'frequent');
  assert.equal(verifyPersonalityPin('9884935236'), true);
  assert.equal(verifyPersonalityPin(' 9884935236 '), true);
  assert.equal(verifyPersonalityPin('wrong-pin'), false);
  assert.equal(verifyPersonalityPin(null), false);

  const studio = sanitizePersonalityStudioConfig({
    personalityVersion: '8.0', personalityName: '  Ayesha Custom ', humorIntensity: 150,
    dramaIntensity: -5, explanationDetail: 'not-a-number', emojiFrequency: 'wild',
    defaultMode: 'unknown', creativity: 37, responseLength: 'LONG',
  });
  assert.equal(studio.personalityVersion, '7.0');
  assert.equal(studio.personalityName, 'Ayesha Custom');
  assert.equal(studio.humorIntensity, 100);
  assert.equal(studio.dramaIntensity, 0);
  assert.equal(studio.explanationDetail, 55);
  assert.equal(studio.emojiFrequency, 'frequent');
  assert.equal(studio.defaultMode, 'normal');
  assert.equal(studio.creativity, 37);
  assert.equal(studio.responseLength, 'BALANCED');
  assert.equal(getPersonalityTag('girlfriend', undefined, { ...studio, defaultMode: 'funny' }), 'Ayesha Custom · AYESHA AI V7 · FUNNY');
});

test('Ayesha V7 composes the six prompt layers from live Personality Studio controls', () => {
  const instruction = buildUnifiedSystemInstruction({
    profile: {
      assistantName: 'NAYRA', character: 'nayra', personality: 'girlfriend',
      personalityNames: { girlfriend: 'AYESHA AI V7', jarvis_pro: 'RASHEED AI', boyfriend: 'ABUBEKER AI' },
      voiceName: 'Kore', bossName: 'Boss', persona: 'friendly', mood: 'happy', language: 'auto',
      autoMemory: true, drivingMode: false, drivingAutoReply: '', proactiveMode: false,
      wakeWordEnabled: false, customInstructions: '', primaryProviderId: 'gemini',
      personalityUnlocked: true,
      personalityStudio: { ...DEFAULT_PERSONALITY_STUDIO_CONFIG, humorIntensity: 95, responseLength: 'DETAILED' },
      ayeshaSubmode: 'funny',
    },
    memories: [], tasks: [], missions: [], leads: [], journal: [],
  });
  for (const layer of ['Layer 1 — Core Identity', 'Layer 2 — Selected Submode', 'Layer 3 — Personality Studio Settings', 'Layer 4 — Language Preferences', 'Layer 5 — Relevant Conversation Context', 'Layer 6 — Safety & Response Rules']) {
    assert.ok(instruction.includes(layer), `missing ${layer}`);
  }
  assert.ok(instruction.includes('Humor engine (95%'));
  assert.ok(instruction.includes('DETAILED length: thorough step-by-step'));
  assert.ok(instruction.includes('FUNNY'));
  assert.ok(instruction.includes('CONVERSATION INTELLIGENCE V6/V7'));
});

test('locked profiles receive neutral Zoya instructions until the personality PIN is unlocked', () => {
  const baseProfile = {
    assistantName: 'ignored', character: 'nayra' as const, personality: 'jarvis_pro' as const,
    personalityNames: { girlfriend: 'AYESHA AI V7', jarvis_pro: 'RASHEED AI', boyfriend: 'ABUBEKER AI' },
    voiceName: 'Charon', bossName: 'Boss', persona: 'calm' as const, mood: 'happy' as const,
    language: 'en' as const, autoMemory: true, drivingMode: false, drivingAutoReply: '',
    proactiveMode: false, wakeWordEnabled: false, customInstructions: '', primaryProviderId: 'gemini',
  };
  const params = { memories: [], tasks: [], missions: [], leads: [], journal: [] };
  const locked = buildUnifiedSystemInstruction({ profile: baseProfile, ...params });
  assert.ok(locked.includes('You are Zoya'));
  assert.ok(locked.includes('locked personality presets are inactive'));
  assert.ok(!locked.includes('You are RASHEED AI'));
  assert.ok(!locked.includes('OUTSMART ASSISTANT'));
  const unlocked = buildUnifiedSystemInstruction({ profile: { ...baseProfile, personalityUnlocked: true }, ...params });
  assert.ok(unlocked.includes('You are RASHEED AI'));
  assert.ok(unlocked.includes('OUTSMART ASSISTANT'));
});

test('personality renaming changes labels only, migrates the legacy V6 label, and stays bounded to three identities', () => {
  assert.equal(sanitizePersonalityNames({ girlfriend: 'AYESHA AI V6' }).girlfriend, 'AYESHA AI V7');
  const names = sanitizePersonalityNames({ girlfriend: '  New Ayesha\nName ', jarvis_pro: '<b>Rasheed</b>'.repeat(10), boyfriend: '', other: 'Not allowed' });
  assert.equal(names.girlfriend, 'New Ayesha Name');
  assert.equal(names.jarvis_pro.length, 24);
  assert.equal(names.boyfriend, 'ABUBEKER AI');
  assert.equal('other' in names, false);
  const profile = { assistantName: 'ignored', character: 'nayra' as const, personality: 'girlfriend' as const, personalityNames: names, voiceName: 'Kore', bossName: 'Boss', persona: 'friendly' as const, mood: 'happy' as const, language: 'auto' as const, autoMemory: true, drivingMode: false, drivingAutoReply: '', proactiveMode: false, wakeWordEnabled: false, customInstructions: '', primaryProviderId: 'gemini', personalityUnlocked: true };
  const prompt = buildUnifiedSystemInstruction({ profile, memories: [{ category: 'preference', title: 'Tea', detail: 'Likes chai' }, { category: 'note', title: 'Unrelated', detail: 'Secret irrelevant detail' }], currentMessage: 'chai', tasks: [], missions: [], leads: [], journal: [] });
  assert.ok(prompt.includes('You are New Ayesha Name'));
  assert.ok(prompt.includes('Likes chai'));
  assert.ok(!prompt.includes('Secret irrelevant detail'));
  const noMemory = buildUnifiedSystemInstruction({ profile: { ...profile, autoMemory: false }, memories: [{ category: 'preference', title: 'Tea', detail: 'Likes chai' }], currentMessage: 'chai', tasks: [], missions: [], leads: [], journal: [] });
  assert.ok(!noMemory.includes('Likes chai'));
});

test('social/call destinations are blocked while weather and remaining Live tools work', async () => {
  for (const url of ['https://www.youtube.com/watch?v=x', 'https://wa.me/1234', 'https://instagram.com/user', 'tel:+15551234567', 'https://discord.gg/invite']) assert.equal(isRemovedSocialOrCallLink(url), true);
  for (const url of ['https://example.com', 'https://open-meteo.com']) assert.equal(isRemovedSocialOrCallLink(url), false);

  const wxMock: typeof fetch = async (url) => {
    if (String(url).includes('geocoding-api.open-meteo.com')) return new Response(JSON.stringify({ results: [{ name: 'Mumbai', country: 'India', latitude: 19.07, longitude: 72.87 }] }), { status: 200 });
    return new Response(JSON.stringify({ current: { temperature_2m: 29.4, apparent_temperature: 32.1, relative_humidity_2m: 72, weather_code: 1, wind_speed_10m: 14.2 } }), { status: 200 });
  };
  const wx = await fetchWeatherForecast({ city: 'Mumbai' }, wxMock);
  assert.equal(wx.city, 'Mumbai'); assert.equal(wx.temperatureC, 29); assert.equal(wx.condition, 'Mainly clear');
  assert.equal(ANDROID_BRIDGE_TOOL_NAMES.has('send_whatsapp_message'), false);
  assert.equal(ANDROID_BRIDGE_TOOL_NAMES.has('search_youtube'), false);
  const liveTools = getUnifiedToolDeclarations(true);
  assert.ok(liveTools.length >= 15);
  for (const decl of liveTools) assert.equal(decl.behavior, Behavior.NON_BLOCKING);
});

test('PairingManager issues 6-digit single-use codes and HMAC device tokens', () => {
  const pm = new PairingManager(60_000);
  const { code } = pm.createCode('user-abc');
  assert.match(code, /^\d{6}$/);

  const redeemed = pm.redeemCode(code, { deviceName: 'Nothing Phone 2', platform: 'android' });
  assert.ok(redeemed);
  assert.equal(redeemed.uid, 'user-abc');
  assert.equal(redeemed.device.platform, 'android');

  // One-time code cannot be redeemed twice
  assert.equal(pm.redeemCode(code, { deviceName: 'Rogue', platform: 'android' }), null);

  const verified = pm.verifyToken(redeemed.deviceToken);
  assert.ok(verified);
  assert.equal(verified.uid, 'user-abc');
  assert.equal(verified.deviceName, 'Nothing Phone 2');

  const customToken = signDeviceToken({
    uid: 'u2',
    deviceId: 'd1',
    deviceName: 'Pixel',
    platform: 'android',
    issuedAt: Date.now(),
  });
  assert.equal(verifyDeviceToken(customToken)?.uid, 'u2');
  assert.equal(verifyDeviceToken(`${customToken}tampered`), null);
});
