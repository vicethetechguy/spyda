import { useCallback, useEffect, useMemo, useState } from 'react'
import { adminListFeedback, adminUpdateFeedback, type AdminFeedback as Feedback, type FeedbackKind, type FeedbackStatus } from '../../lib/feedback'
import { AlertTriangle, Check, Copy, Info, Loader2, MessageSquareText, RefreshCw, Search, Sparkles, Star } from '../ui/icons'

/**
 * Admin → Feedback: what beta testers sent with the F key. Each note shows the
 * tester, where they were and what they last used, and can be triaged.
 */

const KIND: Record<FeedbackKind, { label: string; icon: typeof Sparkles; chip: string }> = {
  bug: { label: 'Bug', icon: AlertTriangle, chip: 'border-[#ff8f5c]/30 bg-[#ff8f5c]/[0.08] text-[#ffab84]' },
  confusing: { label: 'Confusing', icon: Info, chip: 'border-[#8ec5ff]/30 bg-[#8ec5ff]/[0.08] text-[#a9d3ff]' },
  idea: { label: 'Idea', icon: Sparkles, chip: 'border-primary/30 bg-primary/[0.08] text-primary' },
  love: { label: 'Love it', icon: Star, chip: 'border-[#ffd36e]/30 bg-[#ffd36e]/[0.08] text-[#ffd36e]' },
}

const STATUSES: { id: FeedbackStatus; label: string; dot: string }[] = [
  { id: 'new', label: 'New', dot: 'bg-primary' },
  { id: 'reviewing', label: 'Reviewing', dot: 'bg-[#8ec5ff]' },
  { id: 'planned', label: 'Planned', dot: 'bg-[#ffd36e]' },
  { id: 'done', label: 'Done', dot: 'bg-white/40' },
]

const MOODS = ['Frustrated', 'Meh', 'Okay', 'Good', 'Delighted']

function timeAgo(iso: string) {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (!iso || seconds < 60) return 'Just now'
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`
  if (seconds < 7 * 86_400) return `${Math.round(seconds / 86_400)} d ago`
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Sample notes for the local dev preview, where there is no admin sign-in. */
function previewFeedback(): Feedback[] {
  const at = (ms: number) => new Date(Date.now() - ms).toISOString()
  const base = { user_id: 'u', context: { viewport: '1440×900' }, admin_note: '', reviewed_at: null }
  return [
    { ...base, id: 'f1', email: 'ada@studio.ng', spyda_id: 'SPY-3F2A-91C0', kind: 'bug', mood: 2, message: 'When I zoom out the flyer, Shift + scroll stops moving the canvas sideways.', area: 'Canvas editor', tool: 'Zoom out', path: '/editor/7c1e', status: 'new', created_at: at(12 * 60_000) },
    { ...base, id: 'f2', email: 'tobi.motion@gmail.com', spyda_id: 'SPY-81BD-0A44', kind: 'idea', mood: 4, message: 'Let me save my own easing curves and reuse them on other layers.', area: 'Motion studio', tool: 'Animate', path: '/motion', status: 'reviewing', created_at: at(3 * 3_600_000) },
    { ...base, id: 'f3', email: 'kemi@brandhaus.co', spyda_id: 'SPY-C0DE-77F1', kind: 'love', mood: 5, message: 'Magic Layers on a flat JPG is unreal. Saved me an hour.', area: 'Canvas editor', tool: 'Magic Layers', path: '/editor/91aa', status: 'new', created_at: at(26 * 3_600_000) },
    { ...base, id: 'f4', email: 'sam.cuts@outlook.com', spyda_id: 'SPY-5A5A-1234', kind: 'confusing', mood: 3, message: 'Not sure where exported videos go after the render finishes.', area: 'Video editor', tool: 'Export', path: '/video', status: 'planned', admin_note: 'Add a "Show in Drive" button to the export toast.', created_at: at(4 * 86_400_000) },
  ]
}

type StatusFilter = FeedbackStatus | 'open' | 'all'

export function AdminFeedback({ preview = false }: { preview?: boolean }) {
  const [items, setItems] = useState<Feedback[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open')
  const [kindFilter, setKindFilter] = useState<FeedbackKind | 'all'>('all')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setItems(preview ? previewFeedback() : await adminListFeedback())
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load beta feedback.')
    } finally {
      setLoading(false)
    }
  }, [preview])
  useEffect(() => { void load() }, [load])

  const stats = useMemo(() => {
    const week = Date.now() - 7 * 86_400_000
    const moods = items.filter(item => item.mood).map(item => item.mood as number)
    return {
      fresh: items.filter(item => item.status === 'new').length,
      bugs: items.filter(item => item.kind === 'bug' && item.status !== 'done').length,
      week: items.filter(item => new Date(item.created_at).getTime() >= week).length,
      mood: moods.length ? moods.reduce((sum, value) => sum + value, 0) / moods.length : null,
    }
  }, [items])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return items.filter(item =>
      (statusFilter === 'all' || (statusFilter === 'open' ? item.status !== 'done' : item.status === statusFilter))
      && (kindFilter === 'all' || item.kind === kindFilter)
      && (!needle || [item.message, item.email, item.spyda_id, item.area, item.tool, item.admin_note].some(text => text.toLowerCase().includes(needle))))
  }, [items, kindFilter, query, statusFilter])

  const update = async (item: Feedback, status: FeedbackStatus, note?: string) => {
    setBusy(item.id)
    const previous = item
    const next = { ...item, status, admin_note: note ?? item.admin_note, reviewed_at: status === 'new' ? null : new Date().toISOString() }
    setItems(current => current.map(entry => entry.id === item.id ? next : entry))
    try {
      if (!preview) await adminUpdateFeedback(item.id, status, note)
      if (note !== undefined) setNotes(current => { const copy = { ...current }; delete copy[item.id]; return copy })
      setError('')
    } catch (updateError) {
      setItems(current => current.map(entry => entry.id === item.id ? previous : entry))
      setError(updateError instanceof Error ? updateError.message : 'Could not update that feedback.')
    } finally {
      setBusy(null)
    }
  }

  const copy = (item: Feedback) => {
    const text = `[${KIND[item.kind].label}] ${item.area}${item.tool ? ` · ${item.tool}` : ''}\n${item.message}\n— ${item.email || item.spyda_id}, ${new Date(item.created_at).toLocaleString()} (${item.path})`
    void navigator.clipboard?.writeText(text).then(() => { setCopied(item.id); window.setTimeout(() => setCopied(null), 1400) })
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-semibold">Beta feedback</h2>
          <p className="mt-1 text-sm text-muted-foreground">Notes testers send by pressing F while they work.</p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/[0.1] bg-surface-raised px-3 text-sm text-muted-foreground hover:text-foreground">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'New', value: stats.fresh, tone: 'text-primary' },
          { label: 'Open bugs', value: stats.bugs, tone: 'text-[#ffab84]' },
          { label: 'This week', value: stats.week, tone: 'text-foreground' },
          { label: 'Average mood', value: stats.mood == null ? '—' : `${stats.mood.toFixed(1)} / 5`, tone: 'text-[#ffd36e]' },
        ].map(card => (
          <div key={card.label} className="rounded-xl border border-white/[0.08] bg-surface p-4">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{card.label}</p>
            <p className={`mt-2 font-heading text-2xl font-semibold tabular-nums ${card.tone}`}>{card.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div role="tablist" aria-label="Status" className="flex gap-1 overflow-x-auto rounded-xl border border-white/[0.08] bg-surface p-1">
          {([{ id: 'open', label: 'Open' }, ...STATUSES, { id: 'all', label: 'All' }] as { id: StatusFilter; label: string }[]).map(option => {
            const count = option.id === 'all' ? items.length : option.id === 'open' ? items.filter(item => item.status !== 'done').length : items.filter(item => item.status === option.id).length
            return (
              <button key={option.id} type="button" role="tab" aria-selected={statusFilter === option.id} onClick={() => setStatusFilter(option.id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${statusFilter === option.id ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground'}`}>
                {option.label}<span className="text-[11px] tabular-nums opacity-60">{count}</span>
              </button>
            )
          })}
        </div>
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="flex gap-1">
            {(['all', 'bug', 'confusing', 'idea', 'love'] as const).map(kind => (
              <button key={kind} type="button" onClick={() => setKindFilter(kind)} aria-pressed={kindFilter === kind}
                className={`h-8 rounded-full border px-3 text-xs font-medium transition-colors ${kindFilter === kind ? (kind === 'all' ? 'border-white/25 bg-white/[0.08] text-foreground' : KIND[kind].chip) : 'border-white/[0.08] text-muted-foreground hover:text-foreground'}`}>
                {kind === 'all' ? 'All kinds' : KIND[kind].label}
              </button>
            ))}
          </div>
          <label className="relative ml-auto min-w-[200px] flex-1 lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search notes, testers, tools" aria-label="Search feedback"
              className="h-9 w-full rounded-lg border border-white/[0.1] bg-background/60 pl-9 pr-3 text-sm outline-none focus:border-primary/50" />
          </label>
        </div>
      </div>

      {error ? <p role="alert" className="mt-4 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-4 py-3 text-sm text-amber-200">{error}</p> : null}

      {loading && !items.length ? (
        <div className="flex min-h-56 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : visible.length ? (
        <div className="mt-5 space-y-3">
          {visible.map(item => {
            const kind = KIND[item.kind]
            const Icon = kind.icon
            const draft = notes[item.id]
            return (
              <article key={item.id} className={`rounded-xl border bg-surface p-4 sm:p-5 ${item.status === 'new' ? 'border-primary/25' : 'border-white/[0.08]'} ${item.status === 'done' ? 'opacity-70' : ''}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${kind.chip}`}><Icon className="h-3.5 w-3.5" />{kind.label}</span>
                  {item.area ? <span className="rounded-full border border-white/[0.08] px-2.5 py-1 text-[11px] text-muted-foreground">{item.area}{item.tool ? <span className="text-foreground/80"> · {item.tool}</span> : null}</span> : null}
                  {item.mood ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground" title={`Mood: ${MOODS[item.mood - 1]}`}>
                      {MOODS.map((_, index) => <span key={index} className={`h-1.5 w-1.5 rounded-full ${index < (item.mood ?? 0) ? 'bg-[#ffd36e]' : 'bg-white/15'}`} />)}
                      <span className="ml-1">{MOODS[item.mood - 1]}</span>
                    </span>
                  ) : null}
                  <span className="ml-auto text-[11px] text-muted-foreground" title={new Date(item.created_at).toLocaleString()}>{timeAgo(item.created_at)}</span>
                </div>

                <p className="mt-3 whitespace-pre-wrap text-[14px] leading-6 text-foreground">{item.message}</p>

                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  <span className="text-foreground/80">{item.email || 'Unknown tester'}</span>
                  {item.spyda_id ? <span className="font-mono">{item.spyda_id}</span> : null}
                  {item.path ? <span className="font-mono">{item.path}</span> : null}
                  {typeof item.context.viewport === 'string' ? <span>{item.context.viewport}</span> : null}
                  <button type="button" onClick={() => copy(item)} className="inline-flex items-center gap-1 hover:text-foreground">
                    {copied === item.id ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}{copied === item.id ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <div className="mt-4 flex flex-col gap-3 border-t border-white/[0.06] pt-4 lg:flex-row lg:items-center">
                  <div role="radiogroup" aria-label="Status" className="flex gap-1">
                    {STATUSES.map(status => (
                      <button key={status.id} type="button" role="radio" aria-checked={item.status === status.id} disabled={busy === item.id}
                        onClick={() => { if (item.status !== status.id) void update(item, status.id) }}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${item.status === status.id ? 'bg-white/[0.08] text-foreground' : 'text-muted-foreground hover:bg-white/[0.04] hover:text-foreground'}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />{status.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-1 gap-2">
                    <input
                      value={draft ?? item.admin_note}
                      onChange={event => setNotes(current => ({ ...current, [item.id]: event.target.value }))}
                      onKeyDown={event => { if (event.key === 'Enter' && draft !== undefined) void update(item, item.status === 'new' ? 'reviewing' : item.status, draft) }}
                      maxLength={1000}
                      placeholder="Private note: what you'll do about it"
                      aria-label="Admin note"
                      className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-background/60 px-3 text-sm outline-none focus:border-primary/50"
                    />
                    {draft !== undefined && draft !== item.admin_note ? (
                      <button type="button" disabled={busy === item.id} onClick={() => void update(item, item.status === 'new' ? 'reviewing' : item.status, draft)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50">
                        {busy === item.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Save
                      </button>
                    ) : null}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="mt-6 flex flex-col items-center rounded-xl border border-white/[0.08] bg-surface px-6 py-14 text-center">
          <MessageSquareText className="h-7 w-7 text-muted-foreground" />
          <p className="mt-3 text-sm font-semibold">{items.length ? 'Nothing matches these filters' : 'No feedback yet'}</p>
          <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{items.length ? 'Try another status or kind, or clear the search.' : 'When beta testers press F and send a note, it lands here and in your notifications.'}</p>
        </div>
      )}
    </div>
  )
}
