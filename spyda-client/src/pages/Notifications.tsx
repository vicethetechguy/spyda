import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/AuthContext'
import { devPreviewEnabled } from '../lib/dev-preview'
import { useWalletNotifications } from '../lib/useWalletNotifications'
import type { WalletTransaction } from '../lib/wallet'
import { ArrowDownToLine, ArrowLeft, ArrowUpRight, Bell, CheckCheck, Gift, Loader2, RefreshCw, Wallet } from '../components/ui/icons'

/**
 * /notifications: the user's activity on a page of its own, not a dropdown over
 * other pages. The back arrow returns to wherever they came from.
 */

type Filter = 'all' | 'unread' | 'in' | 'out'
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'in', label: 'Credits in' },
  { id: 'out', label: 'Credits out' },
]

const DAY = 86_400_000

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function groupLabel(iso: string, now = new Date()): string {
  if (!iso) return 'Today'
  const day = startOfDay(new Date(iso)), today = startOfDay(now)
  if (day >= today) return 'Today'
  if (day >= today - DAY) return 'Yesterday'
  if (day >= today - 6 * DAY) return 'This week'
  if (new Date(iso).getMonth() === now.getMonth() && new Date(iso).getFullYear() === now.getFullYear()) return 'Earlier this month'
  return new Date(iso).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

function relativeTime(iso: string, now = Date.now()): string {
  if (!iso) return 'Just now'
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000)
  if (seconds < 45) return 'Just now'
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' · ' + new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function kindOf(item: WalletTransaction) {
  if (item.activity_type === 'earned') return { label: 'Reward', icon: Gift, ring: 'border-[#ffd36e]/25 bg-[#ffd36e]/[0.08] text-[#ffd36e]' }
  if (item.amount > 0) return { label: item.activity_type === 'funded' ? 'Funded' : 'Credit', icon: ArrowDownToLine, ring: 'border-primary/25 bg-primary/[0.1] text-primary' }
  return { label: 'Spent', icon: ArrowUpRight, ring: 'border-[#ff8f5c]/25 bg-[#ff8f5c]/[0.07] text-[#ffab84]' }
}

const PREVIEW: WalletTransaction[] = (() => {
  const now = Date.now()
  const at = (ms: number) => new Date(now - ms).toISOString()
  return [
    { id: 'p1', activity_type: 'funded', source: 'paystack', description: 'Wallet funded', amount: 25000, balance_after: 31240, read_at: null, created_at: at(4 * 60_000) },
    { id: 'p2', activity_type: 'spent', source: 'motion', description: 'Motion studio video render', amount: -2000, balance_after: 6240, read_at: null, created_at: at(3 * 3_600_000) },
    { id: 'p3', activity_type: 'earned', source: 'tasks', description: 'Welcome tasks reward', amount: 5000, balance_after: 8240, read_at: at(DAY), created_at: at(DAY + 3_600_000) },
    { id: 'p4', activity_type: 'spent', source: 'canvas', description: 'Spyda AI flyer generation', amount: -120, balance_after: 3240, read_at: at(3 * DAY), created_at: at(3 * DAY) },
    { id: 'p5', activity_type: 'adjustment', source: 'admin', description: 'Credits sent by Spyda', amount: 1000, balance_after: 3360, read_at: at(20 * DAY), created_at: at(20 * DAY) },
  ]
})()

export default function Notifications() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const preview = !user && devPreviewEnabled()
  const live = useWalletNotifications(user?.id, 100)
  const [previewRead, setPreviewRead] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState<Filter>('all')

  const notifications = preview
    ? PREVIEW.map(item => previewRead.has(item.id) ? { ...item, read_at: item.read_at ?? new Date().toISOString() } : item)
    : live.notifications
  const loading = preview ? false : live.loading
  const error = preview ? '' : live.error
  const markRead = (ids?: string[]) => {
    if (preview) { setPreviewRead(new Set(ids ?? PREVIEW.map(item => item.id))); return }
    void live.markRead(ids)
  }

  const unread = notifications.filter(item => !item.read_at).length
  const summary = useMemo(() => {
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
    let added = 0, used = 0
    for (const item of notifications) {
      if (!item.created_at || new Date(item.created_at).getTime() < monthStart) continue
      if (item.amount > 0) added += item.amount
      else used -= item.amount
    }
    return { added, used, balance: notifications[0]?.balance_after ?? null }
  }, [notifications])

  const visible = notifications.filter(item =>
    filter === 'unread' ? !item.read_at : filter === 'in' ? item.amount > 0 : filter === 'out' ? item.amount < 0 : true)
  const groups = useMemo(() => {
    const out: { label: string; items: WalletTransaction[] }[] = []
    for (const item of visible) {
      const label = groupLabel(item.created_at)
      const last = out[out.length - 1]
      if (last?.label === label) last.items.push(item)
      else out.push({ label, items: [item] })
    }
    return out
  }, [visible])

  const goBack = () => {
    // React Router records its position in history.state.idx; 0 means we arrived here directly.
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (idx > 0) navigate(-1)
    else navigate('/workspace')
  }

  const open = (item: WalletTransaction) => {
    if (!item.read_at) markRead([item.id])
    navigate('/workspace?view=wallet')
  }

  return (
    <div className="relative min-h-dvh overflow-x-hidden bg-[#060807] text-foreground">
      {/* A quiet green glow at the top, in the family of the sidebar rail. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(16,122,89,0.32),transparent_70%)]" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-50 [background-image:radial-gradient(1px_1px_at_18%_8%,rgba(255,255,255,0.55),transparent),radial-gradient(1px_1px_at_72%_14%,rgba(255,255,255,0.4),transparent),radial-gradient(1px_1px_at_44%_26%,rgba(255,255,255,0.3),transparent)]" />

      <header className="sticky top-0 z-20 border-b border-white/[0.06] bg-[#060807]/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-4 sm:px-6">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back"
            title="Back"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/[0.1] bg-white/[0.04] text-white/80 transition-[background-color,color,transform] hover:bg-white/[0.08] hover:text-white active:scale-95"
          >
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={2.2} />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="font-heading text-[17px] font-semibold leading-tight text-white">Notifications</h1>
            <p className="text-[11px] text-white/50">{unread ? `${unread} unread` : 'You are all caught up'}</p>
          </div>
          {!preview ? (
            <button type="button" onClick={() => void live.reload()} aria-label="Refresh" title="Refresh" className="grid h-9 w-9 place-items-center rounded-lg text-white/55 transition-colors hover:bg-white/[0.06] hover:text-white">
              <RefreshCw className="h-4 w-4" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => markRead()}
            disabled={!unread}
            aria-label="Mark all read"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold text-primary transition-colors hover:bg-primary/[0.1] disabled:pointer-events-none disabled:opacity-35"
          >
            <CheckCheck className="h-4 w-4" /> <span className="hidden sm:inline">Mark all read</span>
          </button>
        </div>
      </header>

      <main className="relative mx-auto max-w-3xl px-4 pb-24 pt-6 sm:px-6 sm:pt-8">
        {/* This month at a glance. */}
        <section aria-label="This month" className="grid grid-cols-3 gap-2 sm:gap-3">
          {[
            { label: 'Balance', value: summary.balance, tone: 'text-white', prefix: '' },
            { label: 'Added this month', value: summary.added, tone: 'text-primary', prefix: '+' },
            { label: 'Used this month', value: summary.used, tone: 'text-[#ffab84]', prefix: '−' },
          ].map(card => (
            <div key={card.label} className="rounded-2xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] sm:px-4 sm:py-4">
              <p className="truncate text-[10px] font-medium uppercase tracking-[0.12em] text-white/45">{card.label}</p>
              <p className={`mt-1.5 truncate font-heading text-[17px] font-semibold tabular-nums sm:text-[22px] ${card.tone}`}>
                {card.value == null ? '—' : `${card.value && card.prefix ? card.prefix : ''}${card.value.toLocaleString()}`}
              </p>
              <p className="text-[10px] text-white/35">credits</p>
            </div>
          ))}
        </section>

        <div role="tablist" aria-label="Filter notifications" className="mt-6 flex gap-1 overflow-x-auto rounded-xl border border-white/[0.07] bg-white/[0.02] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {FILTERS.map(option => {
            const chosen = filter === option.id
            const count = option.id === 'unread' ? unread : 0
            return (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={chosen}
                onClick={() => setFilter(option.id)}
                className={`inline-flex h-8 flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[12px] font-medium transition-colors ${chosen ? 'bg-white/[0.09] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]' : 'text-white/55 hover:text-white/85'}`}
              >
                {option.label}
                {count ? <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold leading-4 text-primary-foreground">{count}</span> : null}
              </button>
            )
          })}
        </div>

        {loading ? (
          <div className="flex min-h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
        ) : error && !notifications.length ? (
          <div className="mt-8 rounded-2xl border border-amber-300/20 bg-amber-300/[0.05] p-6 text-center text-[13px] text-amber-200">{error}</div>
        ) : groups.length ? (
          <div className="mt-6 space-y-7">
            {groups.map(group => (
              <section key={group.label} aria-label={group.label}>
                <h2 className="mb-2.5 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">{group.label}</h2>
                <ul className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.02] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                  {group.items.map((item, index) => {
                    const kind = kindOf(item)
                    const Icon = kind.icon
                    return (
                      <li key={item.id} style={{ animationDelay: `${Math.min(index, 8) * 30}ms` }} className="animate-[notifications-in_260ms_cubic-bezier(0.22,1,0.36,1)_both] border-b border-white/[0.05] last:border-0">
                        <button type="button" onClick={() => open(item)} className={`group flex w-full items-center gap-3.5 px-4 py-4 text-left transition-colors hover:bg-white/[0.035] sm:px-5 ${item.read_at ? '' : 'bg-primary/[0.035]'}`}>
                          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border ${kind.ring}`}><Icon className="h-[18px] w-[18px]" /></span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <span className={`truncate text-[13.5px] ${item.read_at ? 'font-medium text-white/80' : 'font-semibold text-white'}`}>{item.description}</span>
                              {!item.read_at ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary shadow-[0_0_8px_rgba(34,197,94,0.8)]" aria-label="Unread" /> : null}
                            </span>
                            <span className="mt-1 flex items-center gap-1.5 text-[11px] text-white/45">
                              <span>{kind.label}</span>
                              <span aria-hidden="true">·</span>
                              <span>{relativeTime(item.created_at)}</span>
                              <span aria-hidden="true" className="hidden sm:inline">·</span>
                              <span className="hidden tabular-nums sm:inline">Balance {item.balance_after.toLocaleString()}</span>
                            </span>
                          </span>
                          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold tabular-nums ${item.amount > 0 ? 'bg-primary/[0.1] text-primary' : 'bg-[#ff8f5c]/[0.08] text-[#ffab84]'}`}>
                            {item.amount > 0 ? '+' : '−'}{Math.abs(item.amount).toLocaleString()}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <div className="mt-10 flex flex-col items-center rounded-3xl border border-white/[0.06] bg-white/[0.015] px-6 py-14 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/[0.1] text-primary ring-1 ring-primary/25">
              {filter === 'all' ? <Wallet className="h-6 w-6" /> : <Bell className="h-6 w-6" />}
            </span>
            <p className="mt-4 font-heading text-[15px] font-semibold text-white">{filter === 'unread' ? 'Nothing unread' : filter === 'all' ? 'No activity yet' : 'Nothing here yet'}</p>
            <p className="mt-1 max-w-xs text-[12px] leading-5 text-white/50">Funding, rewards, transfers and spending will appear here as they happen.</p>
          </div>
        )}
      </main>
    </div>
  )
}
