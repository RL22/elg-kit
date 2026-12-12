const PLACEHOLDERS = new Set(['xoxb-' + 'mock-token', 'mock_signing_secret', 'dev_secret_elg']);

const PROVIDERS = {
  openrouter: {
    key: 'OPENROUTER_API_KEY',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'anthropic/claude-sonnet-5.5',
  },
  anthropic: { key: 'ANTHROPIC_API_KEY', baseUrl: undefined, model: 'claude-sonnet-5-5' },
  openai: { key: 'OPENAI_API_KEY', baseUrl: 'https://api.openai.com/v1', model: undefined },
  groq: { key: 'GROQ_API_KEY', baseUrl: 'https://api.groq.com/openai/v1', model: undefined },
  deepseek: { key: 'DEEPSEEK_API_KEY', baseUrl: 'https://api.deepseek.com/v1', model: undefined },
  ollama: { key: undefined, baseUrl: 'http://localhost:11434/v1', model: undefined },
} as const;

export type Provider = keyof typeof PROVIDERS;

/**
 * Picks the endpoint and key for one provider, so a key is never sent to another vendor.
 * Unknown provider names are rejected.
 */
export function providerSettings(config: {
  provider?: string;
  apiKey?: string;
  baseUrl?: string;
  modelId?: string;
}) {
  const env = process.env;
  const provider = (config.provider ||
    env.AI_PROVIDER ||
    (!env.OPENROUTER_API_KEY && env.ANTHROPIC_API_KEY ? 'anthropic' : 'openrouter')) as Provider;
  const entry = PROVIDERS[provider];
  if (!entry) throw new Error(`Unsupported AI_PROVIDER: ${provider}`);
  const ollamaUrl = provider === 'ollama' ? env.OLLAMA_BASE_URL : undefined;
  const modelId = config.modelId || env.AI_MODEL_ID || entry.model;
  if (!modelId) throw new Error(`AI_MODEL_ID is required for AI_PROVIDER=${provider}`);
  return {
    provider,
    modelId,
    apiKey: config.apiKey || (entry.key ? realSecret(env[entry.key]) : 'ollama'),
    baseUrl: config.baseUrl || env.AI_BASE_URL || ollamaUrl || entry.baseUrl,
  };
}

/** Returns undefined for empty values and for template placeholders, so they never act as secrets. */
export function realSecret(value: string | undefined): string | undefined {
  const v = value?.trim();
  if (!v || v.includes('...') || v.startsWith('your_') || PLACEHOLDERS.has(v)) return undefined;
  return v;
}
