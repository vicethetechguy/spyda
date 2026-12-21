import { withBrandContext } from '../brands'
import { referencesIn, type Reference } from '../references'

/**
 * Spyda AI building a whole ebook or deck: the person picks how many pages and
 * how smart the writing is, sees the price, confirms, and Spyda plans an
 * outline then writes the pages a few at a time. The server charges each batch
 * (reserve_studio_build_credits) and refunds it if it fails; these prices
 * mirror the database's studio_page_price.
 */

export const BUILD_LEVELS = [
  { id: 'standard', label: 'Standard', model: 'GPT-6.2 Sol', credits: 5, note: 'Clear, solid pages. Fast.' },
  { id: 'advanced', label: 'Advanced', model: 'GPT-6.3 Astra', credits: 20, note: 'Richer writing and stronger design.' },
  { id: 'expert', label: 'Expert', model: 'GPT-6.3 Astra, thinking harder', credits: 35, note: 'Deepest research and polish. Slower.' },
] as const
export type BuildLevel = (typeof BUILD_LEVELS)[number]['id']

export const BUILD_PAGE_CHOICES = [5, 10, 20, 30] as const
export const MAX_BUILD_PAGES = 50
/** Pages written per request: small enough to finish in time, large enough to keep the look steady. Expert thinks longer, so it writes fewer at once. */
export const BATCH_PAGES = 4
export const batchSizeFor = (level: BuildLevel) => (level === 'expert' ? 3 : BATCH_PAGES)

/** A count already in the request ("a 12-slide deck", "20 pages"), if any. */
export function pagesMentioned(topic: string) {
  const match = topic.match(/\b(\d{1,2})[\s-]*(?:slides?|pages?|chapters?)\b/i)
  const pages = match ? Number(match[1]) : NaN
  return pages >= 1 && pages <= MAX_BUILD_PAGES ? pages : null
}

export type OutlinePage = { title: string; brief: string }
/** `source`: what the server read from websites in the request; sent back with every batch. */
export type Outline = { title: string; look: string; pages: OutlinePage[]; source?: string }

export const levelOf = (id: BuildLevel) => BUILD_LEVELS.find(level => level.id === id) ?? BUILD_LEVELS[0]
export const buildPrice = (pages: number, level: BuildLevel) => clampPages(pages) * levelOf(level).credits
export const clampPages = (pages: number) => Math.max(1, Math.min(MAX_BUILD_PAGES, Math.round(Number(pages) || 1)))

/** The page ranges to write, in order: [[1, 4], [5, 8], ...]. */
export function buildBatches(total: number, size = BATCH_PAGES): Array<[number, number]> {
  const batches: Array<[number, number]> = []
  for (let from = 1; from <= total; from += size) batches.push([from, Math.min(total, from + size - 1)])
  return batches
}

/** A request for a whole new document, rather than a change to the one open. */
export function asksForWholeDocument(instruction: string) {
  return /\b(make|build|create|write|generate|design|produce|turn)\b[\s\S]{0,80}\b(deck|slides?|presentation|ebook|e-book|book|guide|handbook|workbook)\b/i.test(instruction)
}

async function readJson<T>(response: Response): Promise<T> {
  if (response.status === 401) throw new Error('Your session has expired. Sign in again.')
  if (response.status === 408 || response.status === 504) throw new Error('Spyda AI took too long on these pages. Those credits were refunded; continue to try again.')
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload?.ok) throw new Error(payload?.error || `Spyda could not answer (${response.status}).`)
  return payload as T
}

type BuildBase = { topic: string; level: BuildLevel; kind: 'ebook' | 'presentation'; pageSize: { width: number; height: number }; references: Reference[] }

/** Reads the person's @mentions and attachments once, for every request of the build. */
export async function buildReferences(topic: string, attached: Reference[] = []) {
  return referencesIn(topic, attached)
}

export async function requestOutline(input: BuildBase & { pages: number }, headers: Record<string, string>) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ action: 'studio-build', phase: 'outline', ...input, topic: withBrandContext(input.topic, 5600) }),
  })
  // Either the plan, or a question when Spyda has no facts about the subject.
  const { outline, question } = await readJson<{ ok: true; outline?: Outline; question?: string }>(response)
  return { outline, question }
}

export async function requestPages(
  input: BuildBase & { outline: Outline; from: number; to: number; recent: unknown[]; styleSample?: unknown[] },
  headers: Record<string, string>,
) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ action: 'studio-build', phase: 'pages', ...input, topic: withBrandContext(input.topic, 5600) }),
  })
  const result = await readJson<{ ok: true; reply: string; operations: unknown[]; billing?: { creditsCharged: number; walletBalance: number } }>(response)
  return { ...result, pictures: input.references.flatMap(reference => (reference.image ? [reference.image] : [])).slice(0, 4) }
}
