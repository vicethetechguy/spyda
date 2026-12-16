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

/** What Claude is doing while it builds the animation, as the server streams it. */
export type ProductionProgress =
  | { type: 'thinking'; text: string }
  | { type: 'code'; text: string }
  | { type: 'retry'; reason: string }
  | { type: 'status'; text: string }

/**
 * Builds the animation, streaming Claude's progress to onProgress as it works
 * (its plan, then the code as it is written), like watching Claude Code.
 */
export async function produce(request: ProduceRequest, onProgress?: (event: ProductionProgress) => void): Promise<{ title: string; code: string }> {
  const headers = { ...await spydaRequestHeaders({ openai: '', groq: '' }), ...await claudeKeyHeaders() }
  const body = { action: 'produce', stream: true, ...request, ...(request.notes ? { notes: withBrandContext(request.notes, 2900) } : {}), ...(request.fixes ? { fixes: withBrandContext(request.fixes, 5800) } : {}) }
  let response: Response
  try {
    response = await fetch('/api/motion', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
  } catch {
    throw new Error('Spyda could not reach the motion service. Check your connection and try again.')
  }
  if (!/event-stream|ndjson/.test(response.headers.get('content-type') || '')) {
    // Refused before Claude started (sign-in, credits, approvals), or an older server.
    const payload = await response.json().catch(() => ({ ok: false, error: `Spyda could not reach the motion service (${response.status}).` }))
    if (!response.ok || !payload?.ok) {
      if (response.status === 413) throw new Error('The files sent were too large. Remove an asset or use smaller images.')
      throw new Error(payload?.error || 'Spyda could not finish the animation.')
    }
    return settle(request.pipelineId, payload)
  }

  // Server-sent events: 'data: {json}' lines; ': ...' lines are the heartbeat.
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffered = ''
  for (;;) {
    const { done, value } = await reader.read()
    buffered += decoder.decode(value ?? new Uint8Array(), { stream: !done })
    let newline: number
    while ((newline = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, newline).trim()
      buffered = buffered.slice(newline + 1)
      const json = line.startsWith('data:') ? line.slice(5).trim() : line.startsWith('{') ? line : ''
      if (!json) continue
      let event: any
      try { event = JSON.parse(json) } catch { continue }
      if (event.type === 'done') return settle(request.pipelineId, event)
      if (event.type === 'error') throw new Error(event.error || 'Spyda could not finish the animation.')
      if (event.type === 'thinking' || event.type === 'code' || event.type === 'retry' || event.type === 'status') onProgress?.(event)
    }
    if (done) break
  }
  throw new Error('The connection closed before the animation arrived. Check your connection and try again; a rebuild within the next two runs is free.')
}

function settle(pipelineId: string, payload: { title: string; code: string; billing?: Billing }) {
  if (payload.billing) window.dispatchEvent(new CustomEvent('spyda:wallet', { detail: { balance: payload.billing.walletBalance } }))
  window.dispatchEvent(new CustomEvent<MotionRunDetail>(MOTION_RUN_EVENT, { detail: { pipelineId, stage: 'production', billing: payload.billing } }))
  return { title: payload.title, code: payload.code }
}
