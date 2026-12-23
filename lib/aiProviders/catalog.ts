/**
 * AI Provider catalog — CLIENT-SAFE (no secrets, no server imports).
 *
 * Single source of truth for every supported provider. Adding a provider:
 * add one entry here; if it speaks the OpenAI chat API (`wire: 'openai'`),
 * no new adapter code is needed anywhere else.
 */

export type ProviderId =
  | 'claude'
  | 'chatgpt'
  | 'grok'
  | 'gemini'
  | 'deepseek'
  | 'groq'
  | 'mistral'
  | 'openrouter'
  | 'ollama'
  | 'custom'

/** Wire protocol used to talk to the provider. */
export type WireProtocol = 'anthropic' | 'google' | 'openai'

export interface ModelInfo {
  id:          string
  label:       string
  description: string
  orId?:       string   // this model's id on OpenRouter (must exist there exactly; omit if it has none)
}

/** How a config's key routes: the provider's official API, or OpenRouter. */
export type KeyVia = 'official' | 'openrouter'

export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1'
export const OPENROUTER_KEYS_URL = 'https://openrouter.ai/keys'

export interface ProviderInfo {
  id:            ProviderId
  label:         string
  company:       string
  wire:          WireProtocol
  accent:        string          // brand color for UI
  keyHint:       string          // expected key prefix/shape, shown as placeholder
  docsUrl:       string          // where to create a key
  baseUrl?:      string          // default endpoint for openai-wire providers
  requiresKey:   boolean         // ollama typically runs keyless locally
  allowsBaseUrl: boolean         // user may override the endpoint
  isCustom?:     boolean
  playable:      boolean         // can currently be seated at the poker table
  models:        ModelInfo[]     // curated list; users can always type a custom id
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  claude: {
    id: 'claude', label: 'Claude', company: 'Anthropic', wire: 'anthropic',
    accent: '#D97757', keyHint: 'sk-ant-...', docsUrl: 'https://console.anthropic.com/settings/keys',
    requiresKey: true, allowsBaseUrl: false, playable: true,
    models: [
      { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', description: 'Speed and intelligence balance', orId: 'anthropic/claude-sonnet-5.6' },
      { id: 'claude-opus-5-6',   label: 'Claude Opus 5.6',   description: 'Newest Opus, stronger and pricier', orId: 'anthropic/claude-opus-5.6' },
      { id: 'claude-fable-5-2',  label: 'Claude Fable 5.2',  description: 'Highest priced Claude tier here', orId: 'anthropic/claude-fable-5.2' },
      { id: 'claude-haiku-5-5',  label: 'Claude Haiku 5.5',  description: 'Small, fast and cheap', orId: 'anthropic/claude-haiku-5.5' },
      { id: 'claude-opus-4-8',   label: 'Claude Opus 4.8',   description: 'Older Opus', orId: 'anthropic/claude-opus-4.8' },
      { id: 'claude-haiku-4-5',  label: 'Claude Haiku 4.5',  description: 'Older Haiku', orId: 'anthropic/claude-haiku-4.5' },
    ],
  },
  chatgpt: {
    id: 'chatgpt', label: 'ChatGPT', company: 'OpenAI', wire: 'openai',
    accent: '#10A37F', keyHint: 'sk-...', docsUrl: 'https://platform.openai.com/api-keys',
    requiresKey: true, allowsBaseUrl: false, playable: true,
    models: [
      { id: 'gpt-6.2-sol',   label: 'GPT-6.2 Sol',   description: 'Efficient all-rounder', orId: 'openai/gpt-6.2-sol' },
      { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra', description: 'Top tier, most expensive', orId: 'openai/gpt-6.3-astra' },
      { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', description: 'Cheaper than Sol', orId: 'openai/gpt-6.1-terra' },
      { id: 'gpt-6-luna',    label: 'GPT-6 Luna',    description: 'Fast and cheapest', orId: 'openai/gpt-6-luna' },
      { id: 'gpt-5.6-sol',   label: 'GPT-5.6 Sol',   description: 'Previous generation Sol', orId: 'openai/gpt-5.6-sol' },
      { id: 'gpt-5.6-terra', label: 'GPT-5.6 Terra', description: 'Previous generation Terra', orId: 'openai/gpt-5.6-terra' },
      { id: 'gpt-5.6-luna',  label: 'GPT-5.6 Luna',  description: 'Previous generation Luna', orId: 'openai/gpt-5.6-luna' },
      { id: 'gpt-5.5',       label: 'GPT-5.5',       description: 'Older release', orId: 'openai/gpt-5.5' },
      { id: 'gpt-5.2',       label: 'GPT-5.2',       description: 'Older release', orId: 'openai/gpt-5.2' },
      { id: 'gpt-5',         label: 'GPT-5',         description: 'Original GPT-5', orId: 'openai/gpt-5' },
    ],
  },
  grok: {
    id: 'grok', label: 'Grok', company: 'xAI', wire: 'openai',
    accent: '#FF6B35', keyHint: 'xai-...', docsUrl: 'https://console.x.ai',
    baseUrl: 'https://api.x.ai/v1',
    requiresKey: true, allowsBaseUrl: false, playable: true,
    models: [
      { id: 'grok-4.7', label: 'Grok 4.7', description: 'Current flagship', orId: 'x-ai/grok-4.7' },
      { id: 'grok-4.6', label: 'Grok 4.6', description: 'Previous flagship', orId: 'x-ai/grok-4.6' },
      { id: 'grok-4.5', label: 'Grok 4.5', description: 'Older release', orId: 'x-ai/grok-4.5' },
      { id: 'grok-4.3', label: 'Grok 4.3', description: 'Older and cheaper', orId: 'x-ai/grok-4.3' },
    ],
  },
  gemini: {
    id: 'gemini', label: 'Gemini', company: 'Google', wire: 'google',
    accent: '#8B6CFF', keyHint: 'AIza...', docsUrl: 'https://aistudio.google.com/apikey',
    requiresKey: true, allowsBaseUrl: false, playable: true,
    models: [
      { id: 'gemini-3.8-flash',       label: 'Gemini 3.8 Flash',      description: 'Most intelligent Flash', orId: 'google/gemini-3.8-flash' },
      { id: 'gemini-4-argon',         label: 'Gemini 4 Argon',        description: 'Flagship reasoning, pricier', orId: 'google/gemini-4-argon' },
      { id: 'gemini-3.6-flash',       label: 'Gemini 3.6 Flash',      description: 'Older Flash', orId: 'google/gemini-3.6-flash' },
      { id: 'gemini-3.5-flash-lite',  label: 'Gemini 3.5 Flash-Lite', description: 'Low cost', orId: 'google/gemini-3.5-flash-lite' },
      { id: 'gemini-3.1-flash-lite',  label: 'Gemini 3.1 Flash-Lite', description: 'Low cost, older', orId: 'google/gemini-3.1-flash-lite' },
      { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro',        description: 'Reasoning model, preview', orId: 'google/gemini-3.1-pro-preview' },
      { id: 'gemini-2.5-flash',       label: 'Gemini 2.5 Flash',      description: 'Oldest here, official API only' },
    ],
  },
  deepseek: {
    id: 'deepseek', label: 'DeepSeek', company: 'DeepSeek', wire: 'openai',
    accent: '#00B4D8', keyHint: 'sk-...', docsUrl: 'https://platform.deepseek.com/api_keys',
    baseUrl: 'https://api.deepseek.com',
    requiresKey: true, allowsBaseUrl: false, playable: true,
    models: [
      { id: 'deepseek-flash',    label: 'DeepSeek Flash',    description: 'Current Flash, V4.1 family', orId: 'deepseek/deepseek-v4.1-flash' },
      { id: 'deepseek-v4-pro',   label: 'DeepSeek V4 Pro',   description: 'Largest model, deep reasoning', orId: 'deepseek/deepseek-v4-pro' },
      { id: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash', description: 'Fast and cost-efficient', orId: 'deepseek/deepseek-v4-flash' },
    ],
  },
  groq: {
    id: 'groq', label: 'Groq', company: 'Groq', wire: 'openai',
    accent: '#F55036', keyHint: 'gsk_...', docsUrl: 'https://console.groq.com/keys',
    baseUrl: 'https://api.groq.com/openai/v1',
    requiresKey: true, allowsBaseUrl: false, playable: true,
    models: [
      { id: 'openai/gpt-oss-120b',     label: 'GPT-OSS 120B',  description: 'Large open OpenAI model', orId: 'openai/gpt-oss-120b' },
      { id: 'openai/gpt-oss-20b',      label: 'GPT-OSS 20B',   description: 'Smaller and faster', orId: 'openai/gpt-oss-20b' },
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B', description: 'Meta open model', orId: 'meta-llama/llama-3.3-70b-instruct' },
      { id: 'llama-3.1-8b-instant',    label: 'Llama 3.1 8B',  description: 'Small and quick', orId: 'meta-llama/llama-3.1-8b-instruct' },
      { id: 'qwen/qwen3.8-27b',        label: 'Qwen3.8 27B',   description: 'Alibaba open model', orId: 'qwen/qwen3.8-27b' },
    ],
  },
  mistral: {
    id: 'mistral', label: 'Mistral', company: 'Mistral AI', wire: 'openai',
    accent: '#FA5F1C', keyHint: 'Your Mistral key', docsUrl: 'https://console.mistral.ai/api-keys',
    baseUrl: 'https://api.mistral.ai/v1',
    requiresKey: true, allowsBaseUrl: false, playable: false,
    models: [
      { id: 'mistral-large-latest', label: 'Mistral Large',   description: 'Tracks the newest Large', orId: 'mistralai/mistral-large-4-0' },
      { id: 'mistral-small-latest', label: 'Mistral Small',   description: 'Tracks the newest Small', orId: 'mistralai/mistral-small-2603' },
      { id: 'mistral-large-2512',   label: 'Mistral Large 3', description: 'Pinned snapshot', orId: 'mistralai/mistral-large-2512' },
      { id: 'ministral-8b-latest',  label: 'Ministral 8B',    description: 'Compact model', orId: 'mistralai/ministral-8b-2512' },
      { id: 'open-mistral-nemo',    label: 'Mistral Nemo',    description: 'Open-weights 12B', orId: 'mistralai/mistral-nemo' },
    ],
  },
  openrouter: {
    id: 'openrouter', label: 'OpenRouter', company: 'OpenRouter', wire: 'openai',
    accent: '#94A3B8', keyHint: 'sk-or-...', docsUrl: 'https://openrouter.ai/keys',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresKey: true, allowsBaseUrl: false, playable: false,
    models: [
      { id: 'anthropic/claude-sonnet-5.6', label: 'Claude Sonnet 5.6', description: 'Via OpenRouter' },
      { id: 'anthropic/claude-opus-5.6',   label: 'Claude Opus 5.6',   description: 'Via OpenRouter' },
      { id: 'openai/gpt-6.2-sol',          label: 'GPT-6.2 Sol',       description: 'Via OpenRouter' },
      { id: 'x-ai/grok-4.7',               label: 'Grok 4.7',          description: 'Via OpenRouter' },
      { id: 'google/gemini-3.8-flash',     label: 'Gemini 3.8 Flash',  description: 'Via OpenRouter' },
      { id: 'deepseek/deepseek-v4-pro',    label: 'DeepSeek V4 Pro',   description: 'Via OpenRouter' },
      { id: 'meta-llama/llama-4-scout',    label: 'Llama 4 Scout',     description: 'Via OpenRouter' },
    ],
  },
  ollama: {
    id: 'ollama', label: 'Ollama', company: 'Local', wire: 'openai',
    accent: '#E2E8F0', keyHint: 'ollama (any value works)', docsUrl: 'https://ollama.com/download',
    baseUrl: 'http://localhost:11434/v1',
    requiresKey: false, allowsBaseUrl: true, playable: false,
    models: [
      { id: 'llama3.1',    label: 'Llama 3.1',    description: 'Meta open model' },
      { id: 'qwen3',       label: 'Qwen 3',       description: 'Alibaba open model' },
      { id: 'gemma3',      label: 'Gemma 3',      description: 'Google open model' },
      { id: 'deepseek-r1', label: 'DeepSeek R1',  description: 'Local reasoning model' },
      { id: 'mistral',     label: 'Mistral 7B',   description: 'Compact and quick' },
      { id: 'phi4',        label: 'Phi-4',        description: 'Microsoft small model' },
    ],
  },
  custom: {
    id: 'custom', label: 'Other', company: 'Custom Provider', wire: 'openai',
    accent: '#FFD700', keyHint: 'Your API key', docsUrl: '',
    requiresKey: true, allowsBaseUrl: true, isCustom: true, playable: true,
    models: [], // model id is free-form for custom providers
  },
}

export const PROVIDER_LIST = Object.values(PROVIDERS)

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[]

export function isProviderId(v: unknown): v is ProviderId {
  return typeof v === 'string' && v in PROVIDERS
}

/** Shape returned to the settings UI — never contains key material. */
export interface ProviderConfigDTO {
  provider:        ProviderId
  slot:            number
  via:             KeyVia
  model:           string
  keyLast4:        string
  customName:      string | null
  baseUrl:         string | null
  isActive:        boolean
  status:          'unverified' | 'valid' | 'invalid'
  lastValidatedAt: string | null
  lastError:       string | null
  updatedAt:       string
}
