import { supabase } from './supabase'

export type FeedbackKind = 'idea' | 'bug' | 'love' | 'confusing'

export type FeedbackDraft = {
  kind: FeedbackKind
  mood: number | null
  message: string
  area: string
  tool: string
  path: string
}

const AREAS: [RegExp, string][] = [
  [/^\/editor\//, 'Canvas editor'],
  [/^\/canvas/, 'Canvas home'],
  [/^\/motion/, 'Motion studio'],
  [/^\/video/, 'Video editor'],
  [/^\/studio/, 'Studio'],
  [/^\/drive/, 'Spyda Drive'],
  [/^\/docs\//, 'Spyda Docs'],
  [/^\/sheets\//, 'Spyda Sheets'],
  [/^\/notifications/, 'Notifications'],
  [/^\/workspace/, 'Workspace'],
  [/^\/admin/, 'Admin'],
]

/** A readable name for where the tester is, from the route. */
export function feedbackArea(pathname: string): string {
  // `/editor/new` must win over the generic `/editor/:id`.
  if (pathname.startsWith('/editor/new')) return 'New canvas'
  return AREAS.find(([pattern]) => pattern.test(pathname))?.[1] ?? 'Spyda'
}

/** The name of the control an element belongs to: its button, tab or menu item's label. */
export function controlLabel(target: EventTarget | null): string {
  const element = target as Element | null
  if (!element || typeof element.closest !== 'function') return ''
  const control = element.closest('button, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], a, [aria-label], [title]')
  if (!control || control.closest('[data-feedback-box], [data-feedback-ignore]')) return ''
  const label = control.getAttribute('aria-label') || control.getAttribute('title') || control.textContent || ''
  // "Rectangle, shortcut R" → "Rectangle"; long button text is trimmed.
  return label.replace(/\s+/g, ' ').replace(/,\s*shortcut.*$/i, '').replace(/\s*\((?:shift|ctrl|alt|cmd)[^)]*\)\s*$/i, '').trim().slice(0, 80)
}

/** F opens feedback, except while typing or with a modifier held. */
export function isFeedbackKey(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'repeat' | 'isComposing'> & { target: EventTarget | null }): boolean {
  if (event.key !== 'f' && event.key !== 'F') return false
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.isComposing) return false
  const target = event.target as Partial<HTMLElement> | null
  if (target?.isContentEditable) return false
  const tag = target?.tagName
  return tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT'
}

export async function sendFeedback(draft: FeedbackDraft): Promise<void> {
  const message = draft.message.trim()
  if (!message) throw new Error('Write a few words first.')
  const { error } = await supabase.from('beta_feedback').insert({
    kind: draft.kind,
    mood: draft.mood,
    message: message.slice(0, 4000),
    area: draft.area.slice(0, 120),
    tool: draft.tool.slice(0, 120),
    path: draft.path.slice(0, 300),
    context: {
      viewport: `${window.innerWidth}×${window.innerHeight}`,
      userAgent: navigator.userAgent.slice(0, 300),
    },
  })
  if (error) throw new Error(error.message || 'Your feedback could not be sent.')
}

// ── Admin ────────────────────────────────────────────────────────────────────

export type FeedbackStatus = 'new' | 'reviewing' | 'planned' | 'done'

export type AdminFeedback = {
  id: string
  user_id: string
  email: string
  spyda_id: string
  kind: FeedbackKind
  mood: number | null
  message: string
  area: string
  tool: string
  path: string
  context: Record<string, unknown>
  status: FeedbackStatus
  admin_note: string
  reviewed_at: string | null
  created_at: string
}

export async function adminListFeedback(limit = 300): Promise<AdminFeedback[]> {
  const { data, error } = await supabase.rpc('admin_list_beta_feedback', { p_limit: limit })
  if (error) throw new Error(error.message || 'Could not load beta feedback.')
  return (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    user_id: String(row.user_id || ''),
    email: String(row.email || ''),
    spyda_id: String(row.spyda_id || ''),
    kind: (['idea', 'bug', 'love', 'confusing'].includes(String(row.kind)) ? row.kind : 'idea') as FeedbackKind,
    mood: row.mood == null ? null : Number(row.mood),
    message: String(row.message || ''),
    area: String(row.area || ''),
    tool: String(row.tool || ''),
    path: String(row.path || ''),
    context: row.context && typeof row.context === 'object' ? row.context as Record<string, unknown> : {},
    status: (['new', 'reviewing', 'planned', 'done'].includes(String(row.status)) ? row.status : 'new') as FeedbackStatus,
    admin_note: String(row.admin_note || ''),
    reviewed_at: row.reviewed_at ? String(row.reviewed_at) : null,
    created_at: String(row.created_at || ''),
  }))
}

export async function adminUpdateFeedback(id: string, status: FeedbackStatus, note?: string): Promise<void> {
  const { error } = await supabase.rpc('admin_update_beta_feedback', { p_id: id, p_status: status, p_note: note ?? null })
  if (error) throw new Error(error.message || 'Could not update that feedback.')
}
