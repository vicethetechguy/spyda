import { useSyncExternalStore } from 'react'
import { SPYDA_GPT_ASTRA_ROUND_CREDITS, SPYDA_GPT_IMAGE_ONLY_ROUND_CREDITS, SPYDA_GROQ_GPT_IMAGE_ROUND_CREDITS } from './spyda-api'

/**
 * The models people can pick inside a Spyda AI chat, one at a time or GPT and
 * Claude together. The id is the model mode the server reads (api/_billing.ts).
 */

export type AiMaker = 'openai' | 'claude' | 'qwen'
export type AiModelId = 'duo' | 'claude' | 'openai-astra' | 'openai' | 'groq' | 'groq-only'

export type AiModel = {
  id: AiModelId
  label: string
  /** Fits the closed picker. */
  short: string
  description: string
  makers: AiMaker[]
  /** Credits for one new picture from the workspace chat; its replies are free. */
  imageCredits: number
}

export const AI_MODELS: AiModel[] = [
  { id: 'duo', label: 'GPT + Claude', short: 'GPT + Claude', description: 'Two minds on one job: one makes it, the other checks and improves it', makers: ['openai', 'claude'], imageCredits: SPYDA_GPT_ASTRA_ROUND_CREDITS },
  { id: 'claude', label: 'Claude Opus 5.6', short: 'Claude', description: 'Beautiful writing and careful design', makers: ['claude'], imageCredits: SPYDA_GPT_ASTRA_ROUND_CREDITS },
  { id: 'openai-astra', label: 'GPT-6.3 Astra', short: 'GPT-6.3', description: 'OpenAI’s flagship, strong at everything', makers: ['openai'], imageCredits: SPYDA_GPT_ASTRA_ROUND_CREDITS },
  { id: 'openai', label: 'GPT-6.2 Sol', short: 'GPT-6.2', description: 'Quick and balanced', makers: ['openai'], imageCredits: SPYDA_GPT_IMAGE_ONLY_ROUND_CREDITS },
  { id: 'groq', label: 'Qwen 3.8 + GPT Image', short: 'Qwen', description: 'Fastest replies, GPT-Image for pictures', makers: ['qwen'], imageCredits: SPYDA_GROQ_GPT_IMAGE_ROUND_CREDITS },
  { id: 'groq-only', label: 'Qwen 3.8', short: 'Qwen only', description: 'Chat and Canvas edits only, no new pictures', makers: ['qwen'], imageCredits: 0 },
]
export const aiModel = (id: string) => AI_MODELS.find(model => model.id === id) ?? AI_MODELS[2]

/** The workspace chat and the creation tools each remember their own choice. */
export type ModelScope = 'chat' | 'tools'
const SCOPES: Record<ModelScope, { offers: AiModelId[]; first: AiModelId }> = {
  chat: { offers: ['duo', 'claude', 'openai-astra', 'openai', 'groq', 'groq-only'], first: 'groq' },
  tools: { offers: ['duo', 'claude', 'openai-astra', 'openai'], first: 'openai-astra' },
}
export const modelsFor = (scope: ModelScope) => SCOPES[scope].offers.map(aiModel)

const key = (scope: ModelScope) => `spyda.aiModel.${scope}`
const chosen: Partial<Record<ModelScope, AiModelId>> = {}
const listeners = new Set<() => void>()

export function pickedModel(scope: ModelScope): AiModelId {
  const { offers, first } = SCOPES[scope]
  if (!chosen[scope]) {
    let saved: string | null = null
    try { saved = window.localStorage.getItem(key(scope)) } catch { /* storage off */ }
    chosen[scope] = offers.includes(saved as AiModelId) ? saved as AiModelId : first
  }
  return chosen[scope]!
}
export function pickModel(scope: ModelScope, id: AiModelId) {
  if (!SCOPES[scope].offers.includes(id)) return
  chosen[scope] = id
  try { window.localStorage.setItem(key(scope), id) } catch { /* remembered for this visit */ }
  listeners.forEach(listener => listener())
}
export function useAiModel(scope: ModelScope): [AiModelId, (id: AiModelId) => void] {
  const id = useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener) }, () => pickedModel(scope), () => SCOPES[scope].first)
  return [id, next => pickModel(scope, next)]
}

/** Who answered, as the server reports it ("GPT-6.3 Astra", "GPT + Claude"). */
export const usesClaude = (id: AiModelId) => id === 'claude' || id === 'duo'
