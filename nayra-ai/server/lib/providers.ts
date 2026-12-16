import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { isIP } from 'net';

export type ApiStyle = 'openai' | 'anthropic';

export interface AiProviderMeta {
  id: string;
  name: string;
  baseUrl: string;
  allowedHost: string;
  style: ApiStyle;
  defaultModel: string;
  keyUrl: string;
  envVar: string;
  isFree: boolean;
  note: string;
}

function configuredCustomEndpoint(): { baseUrl: string; host: string } {
  const value = (process.env.CUSTOM_API_BASE_URL || '').trim().replace(/\/$/, '');
  try {
    const parsed = new URL(value);
    const cleanHost = parsed.hostname.replace(/^\[|\]$/g, '');
    const forbidden = parsed.protocol !== 'https:' || parsed.username || parsed.password || isIP(cleanHost) ||
      parsed.hostname === 'localhost' || parsed.hostname.endsWith('.local') ||
      /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(parsed.hostname) ||
      /^172\.(1[6-9]|2[0-9]|3[01])\./.test(parsed.hostname);
    if (forbidden) return { baseUrl: '', host: '' };
    return { baseUrl: parsed.origin + parsed.pathname.replace(/\/$/, ''), host: parsed.hostname };
  } catch { return { baseUrl: '', host: '' }; }
}
const customEndpoint = configuredCustomEndpoint();

export const AI_PROVIDERS: AiProviderMeta[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    allowedHost: 'generativelanguage.googleapis.com',
    style: 'openai',
    defaultModel: 'gemini-4-hydrogen',
    keyUrl: 'https://aistudio.google.com/apikey',
    envVar: 'GEMINI_API_KEY',
    isFree: true,
    note: 'Server-managed primary Gemini engine (also powers Live voice & TTS)',
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    allowedHost: 'api.groq.com',
    style: 'openai',
    defaultModel: 'llama-3.3-70b-versatile',
    keyUrl: 'https://console.groq.com/keys',
    envVar: 'GROQ_API_KEY',
    isFree: true,
    note: 'Ultra-fast free tier inference',
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    allowedHost: 'api.cerebras.ai',
    style: 'openai',
    defaultModel: 'llama-3.3-70b',
    keyUrl: 'https://cloud.cerebras.ai',
    envVar: 'CEREBRAS_API_KEY',
    isFree: true,
    note: 'High daily free cap, very fast typed chat',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    allowedHost: 'openrouter.ai',
    style: 'openai',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    keyUrl: 'https://openrouter.ai/keys',
    envVar: 'OPENROUTER_API_KEY',
    isFree: true,
    note: 'Single key with 25+ :free models',
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    allowedHost: 'integrate.api.nvidia.com',
    style: 'openai',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    keyUrl: 'https://build.nvidia.com',
    envVar: 'NVIDIA_API_KEY',
    isFree: true,
    note: '100+ hosted models with free credits',
  },
  {
    id: 'github',
    name: 'GitHub Models',
    baseUrl: 'https://models.github.ai/inference',
    allowedHost: 'models.github.ai',
    style: 'openai',
    defaultModel: 'openai/gpt-4.1',
    keyUrl: 'https://github.com/settings/personal-access-tokens',
    envVar: 'GITHUB_MODELS_TOKEN',
    isFree: true,
    note: 'GitHub fine-grained token with Models read access',
  },
  {
    id: 'sambanova',
    name: 'SambaNova',
    baseUrl: 'https://api.sambanova.ai/v1',
    allowedHost: 'api.sambanova.ai',
    style: 'openai',
    defaultModel: 'Meta-Llama-3.3-70B-Instruct',
    keyUrl: 'https://cloud.sambanova.ai/apis',
    envVar: 'SAMBANOVA_API_KEY',
    isFree: true,
    note: 'Fast large open models with free tier credits',
  },
  {
    id: 'mistral',
    name: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    allowedHost: 'api.mistral.ai',
    style: 'openai',
    defaultModel: 'mistral-small-latest',
    keyUrl: 'https://console.mistral.ai/api-keys',
    envVar: 'MISTRAL_API_KEY',
    isFree: true,
    note: 'Free Experiment tier',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    allowedHost: 'api.deepseek.com',
    style: 'openai',
    defaultModel: 'deepseek-chat',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    envVar: 'DEEPSEEK_API_KEY',
    isFree: false,
    note: 'Low-cost strong coding & reasoning',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    allowedHost: 'api.openai.com',
    style: 'openai',
    defaultModel: 'gpt-4o-mini',
    keyUrl: 'https://platform.openai.com/api-keys',
    envVar: 'OPENAI_API_KEY',
    isFree: false,
    note: 'GPT-4o / GPT-4.1 models',
  },
  {
    id: 'claude',
    name: 'Claude (Anthropic)',
    baseUrl: 'https://api.anthropic.com/v1',
    allowedHost: 'api.anthropic.com',
    style: 'anthropic',
    defaultModel: 'claude-3-5-haiku-latest',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    envVar: 'ANTHROPIC_API_KEY',
    isFree: false,
    note: 'Anthropic Claude reasoning models',
  },
  {
    id: 'custom',
    name: 'Custom OpenAI-compatible API',
    baseUrl: customEndpoint.baseUrl,
    allowedHost: customEndpoint.host,
    style: 'openai',
    defaultModel: process.env.CUSTOM_API_MODEL || 'custom-model',
    keyUrl: '',
    envVar: 'CUSTOM_API_KEY',
    isFree: false,
    note: customEndpoint.baseUrl ? 'Server-configured HTTPS endpoint (fixed host; OpenAI-compatible)' : 'Set CUSTOM_API_BASE_URL on the server first',
  },
];

export function getProviderById(id: string): AiProviderMeta | undefined {
  return AI_PROVIDERS.find((p) => p.id === id);
}

export interface ProviderUserPref {
  providerId: string;
  enabled: boolean;
  model: string;
  priority: number;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiFailoverAttempt {
  providerId: string;
  providerName: string;
  ok: boolean;
  error?: string;
}

export interface AiRouterResult {
  text: string;
  providerId: string;
  providerName: string;
  model: string;
  attempts: AiFailoverAttempt[];
}

// AES-256-GCM Vault for optional user-supplied third-party provider keys
// Key derivation uses server-side secret or an in-memory random fallback (never exposed to browser)
const RUNTIME_VAULT_KEY = crypto
  .createHash('sha256')
  .update(process.env.PROVIDER_VAULT_SECRET || process.env.GEMINI_API_KEY || crypto.randomBytes(32))
  .digest();

interface VaultFile {
  [uid: string]: {
    [providerId: string]: {
      iv: string;
      tag: string;
      data: string;
    };
  };
}

export function encryptSecret(plaintext: string, key: Buffer = RUNTIME_VAULT_KEY): { iv: string; tag: string; data: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: encrypted.toString('base64'),
  };
}

export function decryptSecret(
  blob: { iv: string; tag: string; data: string },
  key: Buffer = RUNTIME_VAULT_KEY,
): string {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(blob.data, 'base64')), decipher.final()]);
  return decrypted.toString('utf8');
}

export function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export class ProviderKeyVault {
  private vaultPath: string;
  private cache: VaultFile = {};

  constructor(dataDir: string) {
    this.vaultPath = path.join(dataDir, 'provider-vault.json');
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(this.vaultPath)) {
        const raw = JSON.parse(fs.readFileSync(this.vaultPath, 'utf8')) as VaultFile;
        if (raw && typeof raw === 'object') this.cache = raw;
      }
    } catch {
      this.cache = {};
    }
  }

  private save() {
    try {
      const dir = path.dirname(this.vaultPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.vaultPath, JSON.stringify(this.cache, null, 2), 'utf8');
    } catch (err) {
      console.warn('Could not save encrypted provider vault:', err);
    }
  }

  setGeminiSlot(uid: string, slot: number, rawKey: string) {
    if (!Number.isInteger(slot) || slot < 1 || slot > 5) throw new Error('Gemini key slot must be between 1 and 5.');
    const clean = rawKey.trim().replace(/^Bearer\s+/i, '').trim();
    if (!clean) throw new Error('Gemini API key is required.');
    if (!this.cache[uid]) this.cache[uid] = {};
    this.cache[uid][`gemini_slot_${slot}`] = encryptSecret(clean);
    this.save();
  }

  clearGeminiSlot(uid: string, slot: number) {
    if (!Number.isInteger(slot) || slot < 1 || slot > 5) throw new Error('Gemini key slot must be between 1 and 5.');
    if (this.cache[uid]) delete this.cache[uid][`gemini_slot_${slot}`];
    this.save();
  }

  getGeminiSlots(uid: string): Array<{ slot: number; hasKey: boolean; maskedKey: string }> {
    return Array.from({ length: 5 }, (_, index) => {
      const slot = index + 1;
      const key = this.getGeminiSlot(uid, slot);
      return { slot, hasKey: Boolean(key), maskedKey: key ? maskApiKey(key) : '' };
    });
  }

  getGeminiSlot(uid: string, slot: number): string {
    if (!Number.isInteger(slot) || slot < 1 || slot > 5) return '';
    const blob = this.cache[uid]?.[`gemini_slot_${slot}`];
    if (!blob) return '';
    try { return decryptSecret(blob).trim(); } catch { return ''; }
  }

  setKey(uid: string, providerId: string, rawKey: string) {
    if (providerId === 'gemini') {
      throw new Error('Google Gemini uses the server-managed GEMINI_API_KEY secret or one of five encrypted user slots.');
    }
    const clean = rawKey.trim().replace(/^Bearer\s+/i, '').trim();
    if (!this.cache[uid]) this.cache[uid] = {};
    if (!clean) {
      delete this.cache[uid][providerId];
    } else {
      this.cache[uid][providerId] = encryptSecret(clean);
    }
    this.save();
  }

  getKey(uid: string, providerId: string, geminiSlot?: number): string {
    const meta = getProviderById(providerId);
    if (!meta) return '';
    if (providerId === 'gemini') {
      if (Number.isInteger(geminiSlot) && geminiSlot! >= 1 && geminiSlot! <= 5) {
        const selected = this.getGeminiSlot(uid, geminiSlot!); if (selected) return selected;
      }
      const envKey = (process.env.GEMINI_API_KEY || '').trim();
      if (envKey) return envKey;
      for (let slot = 1; slot <= 5; slot++) { const key = this.getGeminiSlot(uid, slot); if (key) return key; }
      return '';
    }
    const enc = this.cache[uid]?.[providerId] || (uid === 'local-preview' ? this.cache['local-preview']?.[providerId] : undefined);
    if (enc) {
      try {
        return decryptSecret(enc).trim();
      } catch {
        return '';
      }
    }
    return (process.env[meta.envVar] || '').trim();
  }

  hasUserKey(uid: string, providerId: string): boolean {
    if (providerId === 'gemini') return this.getGeminiSlots(uid).some((slot) => slot.hasKey);
    return Boolean(this.cache[uid]?.[providerId] || (uid === 'local-preview' ? this.cache['local-preview']?.[providerId] : undefined));
  }
}

export function buildProviderOrder(
  primaryProviderId: string,
  prefs: Record<string, ProviderUserPref>,
): Array<{ meta: AiProviderMeta; model: string; enabled: boolean; priority: number }> {
  return AI_PROVIDERS.map((meta, idx) => {
    const pref = prefs[meta.id];
    return {
      meta,
      model: pref?.model?.trim() || meta.defaultModel,
      enabled: pref ? pref.enabled : true,
      priority: pref?.priority ?? idx + 1,
    };
  }).sort((a, b) => {
    if (a.meta.id === primaryProviderId && b.meta.id !== primaryProviderId) return -1;
    if (b.meta.id === primaryProviderId && a.meta.id !== primaryProviderId) return 1;
    return a.priority - b.priority;
  });
}

function assertAllowedProviderUrl(urlString: string, allowedHost: string) {
  const parsed = new URL(urlString);
  if (parsed.protocol !== 'https:' || parsed.hostname !== allowedHost) {
    throw new Error(`Blocked unexpected provider host: ${parsed.hostname}`);
  }
}

export async function fetchProviderModels(
  provider: AiProviderMeta,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  if (!apiKey) {
    throw new Error(`${provider.name} API key is not configured.`);
  }
  if (!provider.baseUrl || !provider.allowedHost) throw new Error('Configure CUSTOM_API_BASE_URL on the server with an HTTPS OpenAI-compatible endpoint.');
  const url = `${provider.baseUrl.replace(/\/$/, '')}/models`;
  assertAllowedProviderUrl(url, provider.allowedHost);

  const headers: Record<string, string> = {};
  if (provider.style === 'anthropic') {
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else {
    headers['Authorization'] = `Bearer ${apiKey}`;
    if (provider.id === 'openrouter') {
      headers['HTTP-Referer'] = process.env.APP_URL || 'https://nayra-ai.local';
      headers['X-Title'] = 'NAYRA AI';
    }
  }

  const resp = await fetchImpl(url, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(12_000),
  });
  const raw = await resp.text();
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}: ${raw.slice(0, 160)}`);
  }
  const parsed = JSON.parse(raw) as { data?: Array<{ id?: string }> };
  const ids = (parsed.data || [])
    .map((m) => (typeof m?.id === 'string' ? m.id.trim() : ''))
    .filter(Boolean)
    .sort();
  return ids.length ? ids : [provider.defaultModel];
}

export async function callProviderOnce(
  provider: AiProviderMeta,
  apiKey: string,
  model: string,
  messages: AiChatMessage[],
  systemInstruction?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  if (!apiKey) {
    throw new Error(`${provider.name} API key is missing.`);
  }
  if (!provider.baseUrl || !provider.allowedHost) throw new Error('Configure CUSTOM_API_BASE_URL on the server with an HTTPS OpenAI-compatible endpoint.');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  let url = '';
  let payload: Record<string, unknown> = {};

  if (provider.style === 'anthropic') {
    url = `${provider.baseUrl.replace(/\/$/, '')}/messages`;
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
    payload = {
      model,
      max_tokens: 1024,
      ...(systemInstruction ? { system: systemInstruction } : {}),
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    };
  } else {
    url = `${provider.baseUrl.replace(/\/$/, '')}/chat/completions`;
    headers['Authorization'] = `Bearer ${apiKey}`;
    if (provider.id === 'openrouter') {
      headers['HTTP-Referer'] = process.env.APP_URL || 'https://nayra-ai.local';
      headers['X-Title'] = 'NAYRA AI';
    }
    const openAiMessages: Array<{ role: string; content: string }> = [];
    if (systemInstruction) {
      openAiMessages.push({ role: 'system', content: systemInstruction });
    }
    for (const m of messages) {
      openAiMessages.push({ role: m.role, content: m.content });
    }
    payload = {
      model,
      messages: openAiMessages,
    };
  }

  assertAllowedProviderUrl(url, provider.allowedHost);

  const resp = await fetchImpl(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25_000),
  });
  const raw = await resp.text();
  if (!resp.ok) {
    const hint =
      resp.status === 401 || resp.status === 403
        ? 'invalid key/permission'
        : resp.status === 404
          ? 'invalid model or URL'
          : resp.status === 429
            ? 'rate limit'
            : 'upstream error';
    throw new Error(`HTTP ${resp.status} (${hint}): ${raw.slice(0, 140)}`);
  }

  const json = JSON.parse(raw) as {
    content?: Array<{ text?: string }>;
    choices?: Array<{ message?: { content?: string } }>;
  };

  const text =
    provider.style === 'anthropic'
      ? (json.content || []).map((c) => c.text || '').join('')
      : json.choices?.[0]?.message?.content || '';

  if (!text.trim()) {
    throw new Error(`${provider.name} returned an empty reply.`);
  }
  return text.trim();
}

export async function routeChatWithFailover(params: {
  uid: string;
  vault: ProviderKeyVault;
  primaryProviderId: string;
  prefs: Record<string, ProviderUserPref>;
  messages: AiChatMessage[];
  systemInstruction?: string;
  fetchImpl?: typeof fetch;
  geminiKeySlot?: number;
}): Promise<AiRouterResult> {
  const { uid, vault, primaryProviderId, prefs, messages, systemInstruction, fetchImpl, geminiKeySlot } = params;
  const ordered = buildProviderOrder(primaryProviderId, prefs).filter((item) => item.enabled);
  const attempts: AiFailoverAttempt[] = [];

  for (const item of ordered) {
    const key = vault.getKey(uid, item.meta.id, geminiKeySlot);
    if (!key) continue;
    try {
      const text = await callProviderOnce(
        item.meta,
        key,
        item.model,
        messages,
        systemInstruction,
        fetchImpl,
      );
      attempts.push({ providerId: item.meta.id, providerName: item.meta.name, ok: true });
      return {
        text,
        providerId: item.meta.id,
        providerName: item.meta.name,
        model: item.model,
        attempts,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      attempts.push({
        providerId: item.meta.id,
        providerName: item.meta.name,
        ok: false,
        error: msg,
      });
    }
  }

  const summary = attempts.length
    ? attempts.map((a) => `${a.providerName}: ${a.error}`).join(' | ')
    : 'No AI provider keys configured.';
  throw new Error(`All configured AI providers failed: ${summary}`);
}
