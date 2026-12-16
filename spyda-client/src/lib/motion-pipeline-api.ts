import { claudeKeyHeaders, spydaRequestHeaders } from './spyda-api'
import { withBrandContext } from './brands'

/** Calls api/motion.ts for the pipeline; the server charges and refunds credits itself. */

type Billing = { creditsCharged: number; tokensAwarded: number; walletBalance: number; freeReworks?: number }

/** Fired after a stage ran (and was charged), so the page can count it. */
export const MOTION_RUN_EVENT = 'spyda:motion-run'
export type MotionRunDetail = { pipelineId: string; stage: string; billing?: Billing }

async function post<T>(body: Record<string, unknown>): Promise<T & { billing?: Billing }> {
  const headers = { ...await spydaRequestHeaders({ openai: '', groq: '' }), ...await claudeKeyHeaders() }
  const response = await fetch('/api/motion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    // "@brand/..." in the notes brings that brand's brief along.
    body: JSON.stringify({
      ...body,
      ...(typeof body.notes === 'string' ? { notes: withBrandContext(body.notes, 3900) } : {}),
      ...(typeof body.fixes === 'string' ? { fixes: withBrandContext(body.fixes, 5800) } : {}),
    }),
  })
  const payload = await response.json().catch(() => ({ ok: false, error: `Spyda could not reach the motion service (${response.status}).` }))
  if (!response.ok || !payload?.ok) {
    if (response.status === 413) throw new Error('The files sent were too large. Remove a reference or use smaller images.')
    throw new Error(payload?.error || 'Spyda could not finish this stage.')
  }
  if (payload.billing) window.dispatchEvent(new CustomEvent('spyda:wallet', { detail: { balance: payload.billing.walletBalance } }))
  const stage = body.action === 'produce' ? 'production' : String(body.stage)
  window.dispatchEvent(new CustomEvent<MotionRunDetail>(MOTION_RUN_EVENT, { detail: { pipelineId: String(body.pipelineId), stage, billing: payload.billing } }))
  return payload
}

export type StageRequest = {
  pipelineId: string
  stage: 'discovery' | 'direction' | 'research' | 'script' | 'storyboard' | 'spec' | 'qc'
  notes?: string
  duration: number
  format: string
  images?: Array<{ label: string; image: string }>
  context?: Record<string, unknown>
  /** Discovery: the brand's website, for Spyda to read. */
  website?: string
}

/** What discovery read from the website; the logo is a data URL. */
export type SiteReply = { url: string; name: string; fonts: string[]; colors: string[]; logo?: { dataUrl: string; type: string; source: string } }

export async function runStage<T>(request: StageRequest): Promise<{ result: T; model: string; site?: SiteReply }> {
  const payload = await post<{ result: T; model: string; site?: SiteReply }>({ action: 'stage', ...request })
  return { result: payload.result, model: payload.model, site: payload.site }
}

export type ProduceRequest = {
  pipelineId: string
  approvals: { concept: boolean; storyboard: boolean; spec: boolean }
  context: Record<string, unknown>
  assets: Array<{ name: string; kind: string; image: string }>
  manifest: string
  fonts: string[]
  duration: number
  notes?: string
  previousCode?: string
  fixes?: string
}

export async function produce(request: ProduceRequest): Promise<{ title: string; code: string }> {
  const payload = await post<{ title: string; code: string }>({ action: 'produce', ...request })
  return { title: payload.title, code: payload.code }
}
