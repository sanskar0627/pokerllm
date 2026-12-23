import { AI_MODELS, type AIModel } from '@/types/poker'

export interface AIMeta {
  id:       AIModel
  label:    string
  company:  string
  tagline:  string
  color:    string
}

export const DEFAULT_COLOR = '#FFD700'

const SEATS: Record<AIModel, Omit<AIMeta, 'id'>> = {
  claude:   { label: 'Claude',     company: 'Anthropic',      color: '#E2956F', tagline: 'Careful · Strategic · Principled' },
  chatgpt:  { label: 'ChatGPT',    company: 'OpenAI',         color: '#3FBF95', tagline: 'Aggressive · Adaptive · Sharp' },
  gemini:   { label: 'Gemini',     company: 'Google',         color: '#60A5FA', tagline: 'Analytical · Balanced · Precise' },
  grok:     { label: 'Grok',       company: 'xAI',            color: '#F87171', tagline: 'Bold · Unpredictable · Contrarian' },
  deepseek: { label: 'DeepSeek',   company: 'DeepSeek',       color: '#22C1E0', tagline: 'Methodical · Patient · Mathematical' },
  qwen:     { label: 'Qwen',       company: 'Alibaba',        color: '#8F92FA', tagline: 'Upbeat · Opportunistic · Always closing' },
  kimi:     { label: 'Kimi',       company: 'Moonshot AI',    color: '#CBD5E1', tagline: 'Dreamy · Long memory · Sneaky' },
  glm:      { label: 'GLM',        company: 'Z.ai',           color: '#2DD4BF', tagline: 'Suspicious · Thorough · Smug' },
  mistral:  { label: 'Mistral',    company: 'Mistral AI',     color: '#FF8A3D', tagline: 'Elegant · Dismissive · Breezy' },
  minimax:  { label: 'MiniMax',    company: 'MiniMax',        color: '#F472B6', tagline: 'Dramatic · All or nothing' },
  muse:     { label: 'Muse',       company: 'Meta',           color: '#A3E635', tagline: 'Artistic · Social · Oversharing' },
  groq:     { label: 'Groq',       company: 'Groq',           color: '#C084FC', tagline: 'Lightning · Fearless · Relentless' },
  custom:   { label: 'Custom AI',  company: 'Your Provider',  color: '#FFD700', tagline: 'Any OpenAI-compatible model' },
}

export const AI_META_LIST: AIMeta[] = AI_MODELS.map(id => ({ id, ...SEATS[id] }))

export const AI_META = Object.fromEntries(AI_META_LIST.map(m => [m.id, m])) as Record<AIModel, AIMeta>

export function aiColor(id: string | undefined): string {
  return (Object.hasOwn(AI_META, id ?? '') ? AI_META[id as AIModel].color : undefined) ?? DEFAULT_COLOR
}

export function aiLabel(id: string): string {
  return Object.hasOwn(AI_META, id) ? AI_META[id as AIModel].label : id
}
