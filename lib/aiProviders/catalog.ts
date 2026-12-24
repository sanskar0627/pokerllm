import { AI_META } from '@/lib/aiMeta'
import { AI_MODELS, type AIModel } from '@/types/poker'

export type ProviderId = AIModel | 'openrouter' | 'ollama'

export type WireProtocol = 'anthropic' | 'google' | 'openai'

export interface ModelInfo {
  id:          string
  label:       string
  description: string
  orId?:       string
  effort?:     boolean
}

export type KeyVia = 'official' | 'openrouter'

export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1'
export const OPENROUTER_KEYS_URL = 'https://openrouter.ai/keys'

export interface ProviderInfo {
  id:            ProviderId
  label:         string
  company:       string
  wire:          WireProtocol
  accent:        string
  keyHint:       string
  docsUrl:       string
  baseUrl?:      string
  requiresKey:   boolean
  allowsBaseUrl: boolean
  isCustom?:     boolean
  playable:      boolean
  effort?:       boolean
  tokenParam?:   'max_completion_tokens'
  models:        ModelInfo[]
}

const seat = (id: AIModel) => {
  const { label, company, color } = AI_META[id]
  return { id, label, company, accent: color, playable: true }
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  claude: {
    ...seat('claude'), wire: 'anthropic',
    keyHint: 'sk-ant-...', docsUrl: 'https://console.anthropic.com/settings/keys',
    requiresKey: true, allowsBaseUrl: false,
    models: [
      { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', description: 'Speed and intelligence balance', orId: 'anthropic/claude-sonnet-5.6', effort: true },
      { id: 'claude-opus-5-6',   label: 'Claude Opus 5.6',   description: 'Newest Opus, stronger and pricier', orId: 'anthropic/claude-opus-5.6', effort: true },
      { id: 'claude-fable-5-2',  label: 'Claude Fable 5.2',  description: 'Highest priced Claude tier here', orId: 'anthropic/claude-fable-5.2', effort: true },
      { id: 'claude-haiku-5-5',  label: 'Claude Haiku 5.5',  description: 'Small, fast and cheap', orId: 'anthropic/claude-haiku-5.5', effort: true },
      { id: 'claude-opus-4-8',   label: 'Claude Opus 4.8',   description: 'Older Opus', orId: 'anthropic/claude-opus-4.8' },
      { id: 'claude-haiku-4-5',  label: 'Claude Haiku 4.5',  description: 'Older Haiku', orId: 'anthropic/claude-haiku-4.5' },
    ],
  },
  chatgpt: {
    ...seat('chatgpt'), wire: 'openai',
    keyHint: 'sk-...', docsUrl: 'https://platform.openai.com/api-keys',
    requiresKey: true, allowsBaseUrl: false, effort: true, tokenParam: 'max_completion_tokens',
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
    ...seat('grok'), wire: 'openai',
    keyHint: 'xai-...', docsUrl: 'https://console.x.ai',
    baseUrl: 'https://api.x.ai/v1',
    requiresKey: true, allowsBaseUrl: false, effort: true,
    models: [
      { id: 'grok-4.7', label: 'Grok 4.7', description: 'Current flagship', orId: 'x-ai/grok-4.7' },
      { id: 'grok-4.6', label: 'Grok 4.6', description: 'Previous flagship', orId: 'x-ai/grok-4.6' },
      { id: 'grok-4.5', label: 'Grok 4.5', description: 'Older release', orId: 'x-ai/grok-4.5' },
      { id: 'grok-4.3', label: 'Grok 4.3', description: 'Older and cheaper', orId: 'x-ai/grok-4.3' },
    ],
  },
  gemini: {
    ...seat('gemini'), wire: 'google',
    keyHint: 'AIza...', docsUrl: 'https://aistudio.google.com/apikey',
    requiresKey: true, allowsBaseUrl: false, effort: true,
    models: [
      { id: 'gemini-helium',          label: 'Gemini Helium',         description: 'Newest, fast and efficient', orId: 'google/gemini-helium' },
      { id: 'gemini-4-carbon',        label: 'Gemini 4 Carbon',       description: 'Strongest and priciest, paid tier', orId: 'google/gemini-4-carbon' },
      { id: 'gemini-4-neon',          label: 'Gemini 4 Neon',         description: 'Frontier level, paid tier', orId: 'google/gemini-4-neon' },
      { id: 'gemini-4-hydrogen',      label: 'Gemini 4 Hydrogen',     description: 'Everyday Gemini 4', orId: 'google/gemini-4-hydrogen' },
      { id: 'gemini-3.8-flash',       label: 'Gemini 3.8 Flash',      description: 'Previous generation Flash', orId: 'google/gemini-3.8-flash' },
      { id: 'gemini-3.6-flash',       label: 'Gemini 3.6 Flash',      description: 'Older Flash', orId: 'google/gemini-3.6-flash' },
      { id: 'gemini-3.5-flash-lite',  label: 'Gemini 3.5 Flash-Lite', description: 'Low cost', orId: 'google/gemini-3.5-flash-lite' },
      { id: 'gemini-3.1-flash-lite',  label: 'Gemini 3.1 Flash-Lite', description: 'Low cost, older', orId: 'google/gemini-3.1-flash-lite' },
      { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro',        description: 'Reasoning model, preview', orId: 'google/gemini-3.1-pro-preview' },
    ],
  },
  deepseek: {
    ...seat('deepseek'), wire: 'openai',
    keyHint: 'sk-...', docsUrl: 'https://platform.deepseek.com/api_keys',
    baseUrl: 'https://api.deepseek.com',
    requiresKey: true, allowsBaseUrl: false, effort: true,
    models: [
      { id: 'deepseek-flash',  label: 'DeepSeek Flash',  description: 'Current Flash, V4.1 family', orId: 'deepseek/deepseek-v4.1-flash-1214' },
      { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', description: 'Bigger and pricier', orId: 'deepseek/deepseek-v4-pro-0813' },
    ],
  },
  groq: {
    ...seat('groq'), wire: 'openai',
    keyHint: 'gsk_...', docsUrl: 'https://console.groq.com/keys',
    baseUrl: 'https://api.groq.com/openai/v1',
    requiresKey: true, allowsBaseUrl: false,
    models: [
      { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', description: 'Large open OpenAI model', orId: 'openai/gpt-oss-120b', effort: true },
      { id: 'openai/gpt-oss-20b',  label: 'GPT-OSS 20B',  description: 'Smaller and faster', orId: 'openai/gpt-oss-20b', effort: true },
      { id: 'qwen/qwen3.8-27b',    label: 'Qwen3.8 27B',  description: 'Alibaba open model', orId: 'qwen/qwen3.8-27b' },
    ],
  },
  mistral: {
    ...seat('mistral'), wire: 'openai',
    keyHint: 'Your Mistral key', docsUrl: 'https://console.mistral.ai/api-keys',
    baseUrl: 'https://api.mistral.ai/v1',
    requiresKey: true, allowsBaseUrl: false, effort: true,
    models: [
      { id: 'mistral-large-4-0',  label: 'Mistral Large 4', description: 'Current flagship', orId: 'mistralai/mistral-large-4-0' },
      { id: 'mistral-5-flash',    label: 'Mistral 5 Flash', description: 'Newer and cheaper, preview', orId: 'mistralai/mistral-5-flash' },
      { id: 'mistral-5-nano',     label: 'Mistral 5 Nano',  description: 'Fast and cheapest, preview', orId: 'mistralai/mistral-5-nano' },
      { id: 'mistral-small-2603', label: 'Mistral Small 4', description: 'Older small model', orId: 'mistralai/mistral-small-2603', effort: false },
      { id: 'ministral-14b-2512', label: 'Ministral 3 14B', description: 'Compact model', orId: 'mistralai/ministral-14b-2512', effort: false },
    ],
  },
  qwen: {
    ...seat('qwen'), wire: 'openai',
    keyHint: 'sk-...', docsUrl: 'https://modelstudio.console.alibabacloud.com/ap-southeast-1/settings/api-key',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    requiresKey: true, allowsBaseUrl: false, effort: true, tokenParam: 'max_completion_tokens',
    models: [
      { id: 'qwen4-max',     label: 'Qwen4 Max',     description: 'Current flagship', orId: 'qwen/qwen4-max' },
      { id: 'qwen4-35b-a3b', label: 'Qwen4 35B',     description: 'Small and very cheap', orId: 'qwen/qwen4-35b-a3b' },
      { id: 'qwen3.8-max',   label: 'Qwen3.8 Max',   description: 'Previous flagship, pricier', orId: 'qwen/qwen3.8-max-0902' },
      { id: 'qwen3.8-flash', label: 'Qwen3.8 Flash', description: 'Fast and cheap', orId: 'qwen/qwen3.8-flash' },
    ],
  },
  kimi: {
    ...seat('kimi'), wire: 'openai',
    keyHint: 'sk-...', docsUrl: 'https://platform.kimi.ai/console/api-keys',
    baseUrl: 'https://api.moonshot.ai/v1',
    requiresKey: true, allowsBaseUrl: false, effort: true, tokenParam: 'max_completion_tokens',
    models: [
      { id: 'kimi-k3.1-pro',           label: 'Kimi K3.1 Pro',           description: 'Current flagship', orId: 'moonshotai/kimi-k3.1-pro' },
      { id: 'kimi-k3.1-pro-highspeed', label: 'Kimi K3.1 Pro Highspeed', description: 'Same model, 2-3x faster' },
      { id: 'kimi-k3',                 label: 'Kimi K3',                 description: 'Previous flagship', orId: 'moonshotai/kimi-k3' },
    ],
  },
  glm: {
    ...seat('glm'), wire: 'openai',
    keyHint: 'Your Z.ai key', docsUrl: 'https://z.ai/manage-apikey/apikey-list',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    requiresKey: true, allowsBaseUrl: false, effort: true,
    models: [
      { id: 'glm-5.4',        label: 'GLM-5.4',        description: 'Current flagship', orId: 'z-ai/glm-5.4' },
      { id: 'glm-5.3',        label: 'GLM-5.3',        description: 'Previous flagship', orId: 'z-ai/glm-5.3' },
      { id: 'glm-5.3-flashx', label: 'GLM-5.3 FlashX', description: 'Mid price', orId: 'z-ai/glm-5.3-flashx' },
      { id: 'glm-5.3-flash',  label: 'GLM-5.3 Flash',  description: 'Cheapest here', orId: 'z-ai/glm-5.3-flash' },
    ],
  },
  minimax: {
    ...seat('minimax'), wire: 'openai',
    keyHint: 'Your MiniMax key', docsUrl: 'https://platform.minimax.io/console/keys',
    baseUrl: 'https://api.minimax.io/v1',
    requiresKey: true, allowsBaseUrl: false, effort: true, tokenParam: 'max_completion_tokens',
    models: [
      { id: 'MiniMax-M4',           label: 'MiniMax M4',           description: 'Current flagship', orId: 'minimax/minimax-m4' },
      { id: 'MiniMax-M4-Highspeed', label: 'MiniMax M4 Highspeed', description: 'Same model, faster, double price' },
      { id: 'MiniMax-M3.1-Flash',   label: 'MiniMax M3.1 Flash',   description: 'Cheap, tunable reasoning', orId: 'minimax/minimax-m3.1-flash' },
      { id: 'MiniMax-M3',           label: 'MiniMax M3',           description: 'Older release', orId: 'minimax/minimax-m3' },
    ],
  },
  muse: {
    ...seat('muse'), wire: 'openai',
    keyHint: 'LLM_...', docsUrl: 'https://dev.meta.ai/',
    baseUrl: 'https://api.meta.ai/v1',
    requiresKey: true, allowsBaseUrl: false, effort: true, tokenParam: 'max_completion_tokens',
    models: [
      { id: 'muse-spark-1.3',  label: 'Muse Spark 1.3', description: 'Balanced all-rounder', orId: 'meta/muse-spark-1.3' },
      { id: 'muse-ember-1.1',  label: 'Muse Ember 1.1', description: 'Fast and cheapest', orId: 'meta/muse-ember-1.1' },
      { id: 'muse-wonder-1.0', label: 'Muse Wonder',    description: 'Strongest and priciest, preview', orId: 'meta/muse-wonder' },
      { id: 'muse-spark-1.2',  label: 'Muse Spark 1.2', description: 'Previous Spark', orId: 'meta/muse-spark-1.2' },
    ],
  },
  openrouter: {
    id: 'openrouter', label: 'OpenRouter', company: 'OpenRouter', wire: 'openai',
    accent: '#94A3B8', keyHint: 'sk-or-...', docsUrl: 'https://openrouter.ai/keys',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresKey: true, allowsBaseUrl: false, playable: false,
    models: [
      { id: 'anthropic/claude-sonnet-5.6',   label: 'Claude Sonnet 5.6', description: 'Via OpenRouter' },
      { id: 'anthropic/claude-opus-5.6',     label: 'Claude Opus 5.6',   description: 'Via OpenRouter' },
      { id: 'openai/gpt-6.2-sol',            label: 'GPT-6.2 Sol',       description: 'Via OpenRouter' },
      { id: 'x-ai/grok-4.7',                 label: 'Grok 4.7',          description: 'Via OpenRouter' },
      { id: 'google/gemini-helium',          label: 'Gemini Helium',     description: 'Via OpenRouter' },
      { id: 'deepseek/deepseek-v4-pro-0813', label: 'DeepSeek V4 Pro',   description: 'Via OpenRouter' },
      { id: 'qwen/qwen4-max',                label: 'Qwen4 Max',         description: 'Via OpenRouter' },
      { id: 'moonshotai/kimi-k3.1-pro',      label: 'Kimi K3.1 Pro',     description: 'Via OpenRouter' },
      { id: 'z-ai/glm-5.4',                  label: 'GLM-5.4',           description: 'Via OpenRouter' },
      { id: 'meta/muse-spark-1.3',           label: 'Muse Spark 1.3',    description: 'Via OpenRouter' },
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
    ...seat('custom'), label: 'Other', company: 'Custom Provider', wire: 'openai',
    keyHint: 'Your API key', docsUrl: '',
    requiresKey: true, allowsBaseUrl: true, isCustom: true,
    models: [],
  },
}

export const PROVIDER_LIST: ProviderInfo[] = [...AI_MODELS.map(id => PROVIDERS[id]), PROVIDERS.openrouter, PROVIDERS.ollama]

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[]

export function isProviderId(v: unknown): v is ProviderId {
  return typeof v === 'string' && Object.hasOwn(PROVIDERS, v)
}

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
