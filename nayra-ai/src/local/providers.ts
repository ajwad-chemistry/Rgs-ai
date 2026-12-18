export interface LocalProviderDef {
  id: string;
  name: string;
  baseUrl: string;
  style: 'gemini' | 'openai' | 'anthropic';
  defaultModel: string;
  keyUrl: string;
  isFree: boolean;
  note: string;
}

export const LOCAL_PROVIDERS: LocalProviderDef[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    style: 'gemini',
    defaultModel: 'gemini-2.5-flash',
    keyUrl: 'https://aistudio.google.com/apikey',
    isFree: true,
    note: '5 personal key slots supported directly in-app',
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    style: 'openai',
    defaultModel: 'llama-3.3-70b-versatile',
    keyUrl: 'https://console.groq.com/keys',
    isFree: true,
    note: 'Ultra-fast free tier Llama inference',
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    style: 'openai',
    defaultModel: 'llama-3.3-70b',
    keyUrl: 'https://cloud.cerebras.ai',
    isFree: true,
    note: 'High daily free cap, ultra-low latency',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    style: 'openai',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    keyUrl: 'https://openrouter.ai/keys',
    isFree: true,
    note: 'Multi-model router with free models',
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    style: 'openai',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    keyUrl: 'https://build.nvidia.com',
    isFree: true,
    note: 'Free developer credits on NIM',
  },
  {
    id: 'github',
    name: 'GitHub Models',
    baseUrl: 'https://models.inference.ai.azure.com',
    style: 'openai',
    defaultModel: 'gpt-4o-mini',
    keyUrl: 'https://github.com/marketplace/models',
    isFree: true,
    note: 'Use a GitHub PAT with models scope',
  },
  {
    id: 'sambanova',
    name: 'SambaNova',
    baseUrl: 'https://api.sambanova.ai/v1',
    style: 'openai',
    defaultModel: 'Meta-Llama-3.3-70B-Instruct',
    keyUrl: 'https://cloud.sambanova.ai',
    isFree: true,
    note: 'Fast free Llama inference',
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    style: 'openai',
    defaultModel: 'mistral-small-latest',
    keyUrl: 'https://console.mistral.ai/api-keys',
    isFree: true,
    note: 'Free experiment tier available',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    style: 'openai',
    defaultModel: 'deepseek-chat',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    isFree: false,
    note: 'DeepSeek V3 / R1 API',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    style: 'openai',
    defaultModel: 'gpt-4o-mini',
    keyUrl: 'https://platform.openai.com/api-keys',
    isFree: false,
    note: 'GPT-4o / GPT-4.1 models',
  },
  {
    id: 'claude',
    name: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    style: 'anthropic',
    defaultModel: 'claude-3-5-sonnet-latest',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    isFree: false,
    note: 'Claude Sonnet / Haiku',
  },
  {
    id: 'custom',
    name: 'Custom OpenAI API',
    baseUrl: '',
    style: 'openai',
    defaultModel: 'gpt-4o-mini',
    keyUrl: '',
    isFree: true,
    note: 'Any HTTPS OpenAI-compatible endpoint',
  },
];

export const ZOYA_MODE_STYLES: Record<string, string> = {
  normal: 'Warm, friendly, concise Hinglish by default; adapts naturally to Urdu or English.',
  dost: 'Close-friend dost tone with warm playful teasing in Hinglish/Roman Urdu; respectful.',
  professional: 'Composed, precise, structured, crisp; minimal slang.',
  study: 'Patient tutor; explains step-by-step and checks understanding.',
  technical: 'Exact, engineering-first, includes concrete steps and trade-offs.',
  serious: 'Brief, direct, calm, no jokes; safety and accuracy first.',
  funny: 'Light clever humor and warmth without losing clarity or respect.',
};

export const SECRET_PATTERN =
  /\b(password|passcode|otp|pin|cvv|secret\s*key|api\s*key|bearer|sk-[a-z0-9]{12,}|aiza[0-9a-z_-]{16,})\b/i;
