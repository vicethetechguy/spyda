import { useCallback, useEffect, useRef, useState } from 'react'
import type { ElementType, FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  ShieldCheck,
  Loader2,
  Mail,
  Lock,
  Eye,
  EyeOff,
  LogOut,
  Ticket,
  Users as UsersIcon,
  LayoutDashboard,
  Check,
  Coins,
  RefreshCw,
  CircleCheck,
  XCircle,
  ArrowLeft,
  Send,
  Gift,
  ExternalLink,
  Clock3,
  Repeat2,
  AtSign,
  Bell,
  CheckCheck,
  MessageSquareText,
  Award,
} from '../components/ui/icons'
import { useAuth } from '../lib/AuthContext'
import { supabase } from '../lib/supabase'
import {
  ADMIN_EMAIL,
  isAdminEmail,
  listCoupons,
  listUsers,
  adjustCredits,
  sendCreditsBySpydaId,
  overviewStats,
  listAdminNotifications,
  markAdminNotificationsRead,
  type AdminNotification,
  type Coupon,
  type AdminUser,
  type OverviewStats,
} from '../lib/admin'
import {
  SPYDA_PINNED_POST_URL,
  WELCOME_REWARD_CREDITS,
  adminListWelcomeRewardClaims,
  adminSetWelcomeRewardCredits,
  adminUpdateWelcomeTask,
  fetchWelcomeRewardCredits,
  fetchWelcomeTasks,
  WELCOME_TASKS,
  type WelcomeTask,
  adminReviewWelcomeRewardClaim,
  type AdminWelcomeRewardClaim,
  type WelcomeRewardStatus,
} from '../lib/rewards'
import { formatSpydaWalletId } from '../lib/code-format'
import { AdminCommunityTasks } from '../components/admin/AdminCommunityTasks'
import { AdminFeedback } from '../components/admin/AdminFeedback'
import { AdminBeta } from '../components/admin/AdminBeta'
import { devPreviewEnabled } from '../lib/dev-preview'

const fmt = (n: number) => n.toLocaleString()
type TabId = 'overview' | 'coupons' | 'users' | 'task-reviews' | 'tasks' | 'claude-costs' | 'feedback' | 'beta'

function notificationTarget(eventType: string): TabId {
  if (eventType === 'task_submitted') return 'task-reviews'
  if (eventType === 'community_task_submitted') return 'tasks'
  if (eventType === 'coupon_redeemed') return 'coupons'
  if (eventType === 'user_joined') return 'users'
  if (eventType === 'beta_feedback') return 'feedback'
  if (eventType === 'beta_joined') return 'beta'
  return 'overview'
}

function AdminNotificationCenter({ onNavigate }: { onNavigate: (tab: TabId) => void }) {
  const [notifications, setNotifications] = useState<AdminNotification[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const panelRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    try {
      setNotifications(await listAdminNotifications())
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Notifications are unavailable.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 15_000)
    const onFocus = () => void load()
    const channel = supabase
      .channel('spyda-admin-notifications')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'admin_notifications' }, () => void load())
      .subscribe()

    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      void supabase.removeChannel(channel)
    }
  }, [load])

  useEffect(() => {
    if (!open) return
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    return () => document.removeEventListener('mousedown', closeOnOutsideClick)
  }, [open])

  const unread = notifications.filter(item => !item.read_at).length

  useEffect(() => {
    const baseTitle = 'Spyda Admin'
    document.title = unread ? `(${unread}) ${baseTitle}` : baseTitle
    return () => { document.title = 'Spyda' }
  }, [unread])

  const markAllRead = async () => {
    try {
      await markAdminNotificationsRead()
      const now = new Date().toISOString()
      setNotifications(current => current.map(item => ({ ...item, read_at: item.read_at || now })))
    } catch (markError) {
      setError(markError instanceof Error ? markError.message : 'Could not mark notifications as read.')
    }
  }

  const openNotification = async (notification: AdminNotification) => {
    if (!notification.read_at) {
      void markAdminNotificationsRead([notification.id]).catch(() => undefined)
      setNotifications(current => current.map(item => item.id === notification.id
        ? { ...item, read_at: new Date().toISOString() }
        : item))
    }
    setOpen(false)
    onNavigate(notificationTarget(notification.event_type))
  }

  return (
    <div ref={panelRef} className="relative">
      <button type="button" onClick={() => setOpen(value => !value)} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} className="spyda-glass relative inline-flex h-9 w-9 items-center justify-center rounded-lg bg-surface-raised text-muted-foreground transition-colors hover:text-foreground">
        <Bell className="h-4 w-4" />
        {unread > 0 && <span className="absolute -right-1.5 -top-1.5 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full border-2 border-[#060608] bg-primary px-1 text-[9px] font-bold text-primary-foreground">{unread > 99 ? '99+' : unread}</span>}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-[72px] z-50 overflow-hidden rounded-xl border border-white/[0.1] bg-[#090b0a] shadow-[0_24px_80px_rgba(0,0,0,.7)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-[390px]">
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3.5">
            <div><p className="font-heading text-sm font-semibold">Activity</p><p className="mt-0.5 text-[10px] text-muted-foreground">{unread} unread notification{unread === 1 ? '' : 's'}</p></div>
            <button type="button" onClick={() => void markAllRead()} disabled={!unread} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-semibold text-primary hover:bg-primary/[0.08] disabled:opacity-40"><CheckCheck className="h-3.5 w-3.5" /> Mark all read</button>
          </div>

          <div className="max-h-[min(65vh,520px)] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {loading ? (
              <div className="flex min-h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
            ) : error && !notifications.length ? (
              <div className="p-5 text-center text-xs leading-5 text-amber-300">{error}</div>
            ) : notifications.length ? notifications.map(notification => (
              <button key={notification.id} type="button" onClick={() => void openNotification(notification)} className={`block w-full border-b border-white/[0.06] px-4 py-3.5 text-left transition-colors last:border-0 hover:bg-white/[0.035] ${notification.read_at ? '' : 'bg-primary/[0.035]'}`}>
                <div className="flex items-start gap-3">
                  <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${notification.read_at ? 'bg-white/15' : 'bg-primary shadow-[0_0_12px_rgba(157,250,176,.6)]'}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold">{notification.title}</span>
                    <span className="mt-1 block text-[11px] leading-5 text-muted-foreground">{notification.message}</span>
                    <span className="mt-2 block text-[9px] uppercase tracking-wide text-muted-foreground">{notification.created_at ? new Date(notification.created_at).toLocaleString() : 'Just now'}</span>
                  </span>
                </div>
              </button>
            )) : (
              <div className="flex min-h-44 flex-col items-center justify-center px-5 text-center"><Bell className="h-6 w-6 text-muted-foreground" /><p className="mt-3 text-sm font-semibold">No activity yet</p><p className="mt-1 text-xs text-muted-foreground">New Spyda activity will appear here.</p></div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function SpydaMark({ className = '' }: { className?: string }) {
  return (
    <img
      src="/assets/spyda-logo.png"
      alt="Spyda"
      className={`shrink-0 object-contain ${className}`}
    />
  )
}

// ── Login gate ────────────────────────────────────────────────────────────────
function AdminLogin() {
  const { signIn } = useAuth()
  const [email, setEmail] = useState(ADMIN_EMAIL)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      if (!isAdminEmail(email)) {
        throw new Error('This portal is for the Spyda administrator only.')
      }
      await signIn(email, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in. Check your credentials.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <SpydaMark className="h-12 w-12 text-lg" />
          <h1 className="mt-4 font-heading text-2xl font-semibold">Spyda Admin</h1>
          <p className="mt-1.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-primary" /> Restricted control panel
          </p>
        </div>

        <form onSubmit={handleSubmit} className="rounded-xl border border-white/[0.08] bg-surface p-6 shadow-xl">
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Admin email</label>
          <div className="relative mb-4">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              autoComplete="username"
              className="h-11 w-full rounded-lg border border-white/[0.1] bg-background/60 pl-10 pr-3 text-sm outline-none focus:border-primary/50"
              placeholder="admin@spydadesigns.xyz"
            />
          </div>

          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Password</label>
          <div className="relative mb-5">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete="current-password"
              className="h-11 w-full rounded-lg border border-white/[0.1] bg-background/60 pl-10 pr-10 text-sm outline-none focus:border-primary/50"
              placeholder="Enter your password"
            />
            <button type="button" onClick={() => setShowPassword(s => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={showPassword ? 'Hide password' : 'Show password'}>
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          {error && <p className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            {loading ? 'Signing in…' : 'Enter admin panel'}
          </button>
        </form>

        <Link to="/" className="mt-6 flex items-center justify-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to Spyda
        </Link>
      </div>
    </div>
  )
}

// ── Overview tab ──────────────────────────────────────────────────────────────
function OverviewTab() {
  const [stats, setStats] = useState<OverviewStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setStats(await overviewStats())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load stats.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const cards = [
    { label: 'Total users', value: stats?.total_users, icon: UsersIcon },
    { label: 'Credits in circulation', value: stats?.total_credits, icon: Coins },
    { label: 'Active coupons', value: stats?.coupons_active, icon: Ticket },
    { label: 'Coupons redeemed', value: stats?.coupons_redeemed, icon: CircleCheck },
    { label: 'Credits from coupons', value: stats?.credits_from_coupons, icon: Coins },
  ]

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h2 className="font-heading text-xl font-semibold">Overview</h2>
          <p className="mt-1 text-sm text-muted-foreground">A live snapshot of the Spyda economy.</p>
        </div>
        <button onClick={load} className="spyda-glass inline-flex h-9 items-center gap-2 rounded-lg bg-surface-raised px-3 text-sm text-muted-foreground hover:text-foreground">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {error && <p className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map(card => (
          <div key={card.label} className="rounded-xl border border-white/[0.08] bg-surface p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <card.icon className="h-4 w-4 text-primary" /> {card.label}
            </div>
            <p className="mt-3 font-heading text-3xl font-semibold">
              {loading || card.value === undefined ? <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" /> : fmt(card.value)}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Coupons tab ───────────────────────────────────────────────────────────────
function CouponsTab() {
  const [coupons, setCoupons] = useState<Coupon[]>([])
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setListError('')
    try {
      setCoupons(await listCoupons())
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not load credit codes.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  return (
    <div>
      <div className="mb-5">
        <h2 className="font-heading text-xl font-semibold">Credit codes</h2>
        <p className="mt-1 text-sm text-muted-foreground">Credit codes are issued by Vigency only. Spyda can't create codes; it accepts Vigency codes once each.</p>
      </div>

      {/* History */}
      <div className="mt-6 flex items-center justify-between">
        <h3 className="font-heading text-base font-semibold">Issued codes</h3>
        <button onClick={load} className="spyda-glass inline-flex h-9 items-center gap-2 rounded-lg bg-surface-raised px-3 text-sm text-muted-foreground hover:text-foreground">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {listError && <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{listError}</p>}

      <div className="mt-3 overflow-hidden rounded-xl border border-white/[0.08]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.08] bg-white/[0.02] text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Credits</th>
                <th className="px-4 py-3 font-semibold">Issuer</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Redeemed by</th>
                <th className="px-4 py-3 font-semibold">Created</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-muted-foreground"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></td></tr>
              ) : coupons.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">No credit codes yet.</td></tr>
              ) : (
                coupons.map(c => (
                  <tr key={c.id} className="border-b border-white/[0.05] last:border-0">
                    <td className="px-4 py-3 font-mono font-medium tracking-wide">{c.code}</td>
                    <td className="px-4 py-3">{fmt(c.credit_amount)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{c.issuer === 'vigency' ? 'Vigency' : 'Old Spyda code (not redeemable)'}</td>
                    <td className="px-4 py-3">
                      {c.status === 'active' ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary"><span className="h-1.5 w-1.5 rounded-full bg-primary" /> Active</span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1 text-xs font-semibold text-muted-foreground"><Check className="h-3 w-3" /> Redeemed</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{c.redeemed_email ?? '—'}</td>
                    <td className="px-4 py-3 text-muted-foreground">{new Date(c.created_at).toLocaleDateString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ── Users tab ─────────────────────────────────────────────────────────────────
function UsersTab() {
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ id: string; text: string; ok: boolean } | null>(null)
  const [recipientSpydaId, setRecipientSpydaId] = useState('')
  const [transferAmount, setTransferAmount] = useState('')
  const [transferNote, setTransferNote] = useState('')
  const [sending, setSending] = useState(false)
  const [transferNotice, setTransferNotice] = useState<{ text: string; ok: boolean } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setUsers(await listUsers())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load users.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const apply = async (userId: string) => {
    const raw = drafts[userId]
    const delta = Number(raw)
    if (!raw || Number.isNaN(delta) || delta === 0) {
      setNotice({ id: userId, text: 'Enter a non-zero amount (use a minus sign to remove).', ok: false })
      return
    }
    setSavingId(userId)
    setNotice(null)
    try {
      const newBalance = await adjustCredits(userId, delta)
      setUsers(prev => prev.map(u => (u.id === userId ? { ...u, wallet_balance: newBalance } : u)))
      setDrafts(prev => ({ ...prev, [userId]: '' }))
      setNotice({ id: userId, text: `Balance updated to ${fmt(newBalance)} credits.`, ok: true })
    } catch (err) {
      setNotice({ id: userId, text: err instanceof Error ? err.message : 'Could not adjust credits.', ok: false })
    } finally {
      setSavingId(null)
    }
  }

  const sendCredits = async (event: FormEvent) => {
    event.preventDefault()
    const normalizedId = recipientSpydaId.trim().toUpperCase()
    const amount = Number(transferAmount)

    if (!/^SPY-[A-F0-9]{4}-[A-F0-9]{4}$/.test(normalizedId)) {
      setTransferNotice({ text: 'Enter a valid Spyda ID in the format SPY-XXXX-XXXX.', ok: false })
      return
    }
    if (!Number.isInteger(amount) || amount < 1 || amount > 10_000_000) {
      setTransferNotice({ text: 'Enter a whole amount between 1 and 10,000,000 credits.', ok: false })
      return
    }

    setSending(true)
    setTransferNotice(null)
    try {
      const result = await sendCreditsBySpydaId(normalizedId, amount, transferNote)
      setUsers(prev => prev.map(user => {
        if (user.id === result.target_user_id) {
          return { ...user, wallet_balance: result.new_balance }
        }
        if (user.is_admin && result.sender_balance !== null) {
          return { ...user, wallet_balance: result.sender_balance }
        }
        return user
      }))
      setRecipientSpydaId('')
      setTransferAmount('')
      setTransferNote('')
      setTransferNotice({
        text: `${fmt(amount)} credits sent to ${result.recipient_email || result.spyda_id}. Recipient balance: ${fmt(result.new_balance)} credits.`,
        ok: true,
      })
    } catch (err) {
      setTransferNotice({
        text: err instanceof Error ? err.message : 'Could not send Spyda credits.',
        ok: false,
      })
    } finally {
      setSending(false)
    }
  }

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h2 className="font-heading text-xl font-semibold">Users</h2>
          <p className="mt-1 text-sm text-muted-foreground">View balances and manually add or remove Spyda credits.</p>
        </div>
        <button onClick={load} className="spyda-glass inline-flex h-9 items-center gap-2 rounded-lg bg-surface-raised px-3 text-sm text-muted-foreground hover:text-foreground">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {error && <p className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

      <form onSubmit={sendCredits} className="mb-6 rounded-xl border border-primary/20 bg-primary/[0.035] p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
            <Send className="h-4 w-4" />
          </span>
          <div>
            <h3 className="font-heading text-base font-semibold">Send Spyda Credits</h3>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">Admin-only wallet transfer. Enter the user’s public Spyda ID shown on their wallet.</p>
          </div>
        </div>

        <div className="mt-5 grid gap-3 lg:grid-cols-[minmax(200px,.8fr)_minmax(160px,.55fr)_minmax(240px,1fr)_auto]">
          <label className="block">
            <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Recipient Spyda ID</span>
            <input
              value={recipientSpydaId}
              onChange={event => setRecipientSpydaId(formatSpydaWalletId(event.target.value))}
              placeholder="SPY-XXXX-XXXX"
              maxLength={13}
              autoComplete="off"
              spellCheck={false}
              className="h-11 w-full rounded-lg border border-white/[0.1] bg-background/60 px-3 font-mono text-sm uppercase outline-none focus:border-primary/50"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Credits</span>
            <input
              type="number"
              min="1"
              max="10000000"
              step="1"
              inputMode="numeric"
              value={transferAmount}
              onChange={event => setTransferAmount(event.target.value)}
              placeholder="Amount"
              className="h-11 w-full rounded-lg border border-white/[0.1] bg-background/60 px-3 text-sm outline-none focus:border-primary/50"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Transfer note</span>
            <input
              value={transferNote}
              onChange={event => setTransferNote(event.target.value)}
              maxLength={120}
              placeholder="Optional reason"
              className="h-11 w-full rounded-lg border border-white/[0.1] bg-background/60 px-3 text-sm outline-none focus:border-primary/50"
            />
          </label>
          <button
            type="submit"
            disabled={sending}
            className="mt-[22px] inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {sending ? 'Sending…' : 'Send credits'}
          </button>
        </div>

        {transferNotice && (
          <p role="status" className={`mt-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${transferNotice.ok ? 'border-primary/25 bg-primary/[0.06] text-primary' : 'border-destructive/30 bg-destructive/10 text-destructive'}`}>
            {transferNotice.ok ? <CircleCheck className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
            {transferNotice.text}
          </p>
        )}
      </form>

      <div className="overflow-hidden rounded-xl border border-white/[0.08]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.08] bg-white/[0.02] text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-semibold">User</th>
                <th className="px-4 py-3 font-semibold">Balance</th>
                <th className="px-4 py-3 font-semibold">Adjust credits</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={3} className="px-4 py-8 text-center text-muted-foreground"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></td></tr>
              ) : users.length === 0 ? (
                <tr><td colSpan={3} className="px-4 py-8 text-center text-muted-foreground">No users found.</td></tr>
              ) : (
                users.map(u => (
                  <tr key={u.id} className="border-b border-white/[0.05] align-top last:border-0">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 font-medium">
                        {u.email}
                        {u.is_admin && <span className="rounded-sm bg-primary/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-primary">Admin</span>}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">Joined {new Date(u.created_at).toLocaleDateString()}</div>
                      <div className="mt-1 font-mono text-[10px] uppercase tracking-wide text-primary/80">{u.spyda_id || `SPY-${u.id.slice(0, 4)}-${u.id.slice(-4)}`}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-heading text-base font-semibold">{fmt(u.wallet_balance)}</span>
                      <span className="ml-1 text-xs text-muted-foreground">credits</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          value={drafts[u.id] ?? ''}
                          onChange={e => setDrafts(prev => ({ ...prev, [u.id]: e.target.value }))}
                          placeholder="e.g. 500 or -200"
                          className="h-9 w-36 rounded-lg border border-white/[0.1] bg-background/60 px-3 text-sm outline-none focus:border-primary/50"
                        />
                        <button
                          onClick={() => apply(u.id)}
                          disabled={savingId === u.id}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
                        >
                          {savingId === u.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Apply
                        </button>
                      </div>
                      {notice && notice.id === u.id && (
                        <p className={`mt-1.5 flex items-center gap-1.5 text-xs ${notice.ok ? 'text-primary' : 'text-destructive'}`}>
                          {notice.ok ? <CircleCheck className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />} {notice.text}
                        </p>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ── Shell ─────────────────────────────────────────────────────────────────────
/**
 * The three welcome tasks new users complete: each one's title, description,
 * account label and link, saved one task at a time.
 */
function WelcomeTasksEditor({ tasks, onSaved }: { tasks: WelcomeTask[]; onSaved: (task: WelcomeTask) => void }) {
  const [drafts, setDrafts] = useState<WelcomeTask[]>(tasks)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [message, setMessage] = useState<{ id: string; ok: boolean; text: string } | null>(null)

  const change = (id: string, patch: Partial<WelcomeTask>) =>
    setDrafts(current => current.map(task => (task.id === id ? { ...task, ...patch } : task)))

  const save = async (task: WelcomeTask) => {
    if (task.title.trim().length < 3 || task.description.trim().length < 3 || !task.account.trim()) {
      setMessage({ id: task.id, ok: false, text: 'Give the task a title, a description and an account label.' })
      return
    }
    if (!/^https:\/\/\S+$/.test(task.url.trim())) {
      setMessage({ id: task.id, ok: false, text: 'The link must be a full address starting with https://' })
      return
    }
    setSavingId(task.id); setMessage(null)
    try {
      const saved = {
        ...task,
        title: task.title.trim(),
        description: task.description.trim(),
        account: task.account.trim(),
        url: task.url.trim(),
      }
      await adminUpdateWelcomeTask(saved)
      onSaved(saved)
      setDrafts(current => current.map(item => item === task ? saved : item))
      setMessage({ id: task.id, ok: true, text: 'Saved. Users see the new wording now.' })
    } catch (error) {
      const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : null
      setMessage({ id: task.id, ok: false, text: code === 'PGRST202'
        ? 'Editing the welcome tasks needs the latest Spyda Supabase migration (20261220000000_editable_welcome_tasks.sql).'
        : error instanceof Error ? error.message : 'Could not save this task.' })
    } finally { setSavingId(null) }
  }

  const field = 'h-10 w-full rounded-lg border border-white/[0.1] bg-background/60 px-3 text-sm outline-none focus:border-primary/50'
  const label = 'mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground'
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      {drafts.map((task, index) => {
        const original = tasks.find(item => item.id === task.id)
        const changed = JSON.stringify(original) !== JSON.stringify(task)
        return (
          <form key={task.id} onSubmit={event => { event.preventDefault(); void save(task) }} className="rounded-xl border border-white/[0.09] bg-surface p-4">
            <p className="text-[10px] font-semibold text-primary">Task 0{index + 1}</p>
            <label className="mt-2 block"><span className={label}>Title</span><input value={task.title} maxLength={80} onChange={event => change(task.id, { title: event.target.value })} className={field} /></label>
            <label className="mt-3 block"><span className={label}>Description</span><textarea value={task.description} maxLength={240} rows={3} onChange={event => change(task.id, { description: event.target.value })} className="w-full resize-y rounded-lg border border-white/[0.1] bg-background/60 p-3 text-sm outline-none focus:border-primary/50" /></label>
            <label className="mt-3 block"><span className={label}>Account label</span><input value={task.account} maxLength={40} placeholder="@spydadesign" onChange={event => change(task.id, { account: event.target.value })} className={field} /></label>
            <label className="mt-3 block"><span className={label}>Link</span><input value={task.url} placeholder="https://x.com/..." onChange={event => change(task.id, { url: event.target.value })} className={`${field} font-mono text-xs`} /></label>
            <button type="submit" disabled={savingId !== null || !changed} className="mt-4 inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{savingId === task.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save task</button>
            {message?.id === task.id ? <p role={message.ok ? 'status' : 'alert'} className={`mt-2 text-xs ${message.ok ? 'text-primary' : 'text-destructive'}`}>{message.text}</p> : null}
          </form>
        )
      })}
    </div>
  )
}

function useWelcomeTasks() {
  const [welcomeTasks, setWelcomeTasks] = useState<WelcomeTask[] | null>(null)

  useEffect(() => {
    let active = true
    void fetchWelcomeTasks()
      .catch(() => WELCOME_TASKS)
      .then(tasks => { if (active) setWelcomeTasks(tasks) })
    return () => { active = false }
  }, [])

  return [welcomeTasks, setWelcomeTasks] as const
}

type ClaudeCostRow = {
  feature: string
  own_key: boolean
  calls: number
  avg_cost_usd: number
  min_cost_usd: number
  max_cost_usd: number
  total_cost_usd: number
  avg_input_tokens: number
  avg_output_tokens: number
  last_at: string
}

/** What Spyda charges for each Claude feature, in credits (1,000 credits = $1). */
const CLAUDE_FEATURE_PRICE: Record<string, { label: string; credits: number | null }> = {
  motion: { label: 'Quick motion (Spyda AI)', credits: 1500 },
  'motion-discovery': { label: 'Motion studio: creative discovery', credits: 400 },
  'motion-research': { label: 'Motion studio: research', credits: 800 },
  'motion-storyboard': { label: 'Motion studio: storyboard', credits: 800 },
  'motion-spec': { label: 'Motion studio: motion specification', credits: 800 },
  'motion-qc': { label: 'Motion studio: quality check', credits: 750 },
  'motion-production': { label: 'Motion studio: production', credits: 3000 },
  'video-cut': { label: 'Video AI: cut', credits: 700 },
  'video-edit': { label: 'Video AI: edit', credits: 700 },
  'video-color': { label: 'Video AI: color', credits: 250 },
  'video-sound': { label: 'Video AI: sound', credits: 250 },
  'video-photo': { label: 'Video AI: photo', credits: 250 },
  'video-export': { label: 'Video AI: export', credits: 250 },
  'video-media': { label: 'Video AI: media', credits: 250 },
  'video-mixer': { label: 'Video AI: mixer', credits: 250 },
  'studio-build': { label: 'Ebooks and slides: Claude writes a batch', credits: null },
  'studio-plan': { label: 'Ebooks and slides: Claude plans (free)', credits: null },
  chat: { label: 'Workspace chat with Claude (free)', credits: null },
  'assist-studio': { label: 'Spyda AI edits with Claude: ebooks and slides (free)', credits: null },
  'assist-canvas': { label: 'Spyda AI edits with Claude: design canvas (free)', credits: null },
  'assist-doc': { label: 'Spyda AI edits with Claude: Docs (free)', credits: null },
  'assist-sheet': { label: 'Spyda AI edits with Claude: Sheets (free)', credits: null },
  'magic-layers': { label: 'Magic Layers Pro (Claude)', credits: 150 },
  'magic-ultra': { label: 'Magic Layers Ultra (Claude part only)', credits: 700 },
}

const usd = (n: number) => `$${Number(n).toFixed(Number(n) < 1 ? 3 : 2)}`

/**
 * What each Claude feature really cost at Anthropic over the chosen period
 * (claude_usage, recorded by api/_claude-usage.ts), next to what Spyda charges.
 */
function ClaudeCostsTab() {
  const [days, setDays] = useState(30)
  const [rows, setRows] = useState<ClaudeCostRow[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setRows(null); setError('')
    void supabase.rpc('admin_claude_usage_summary', { p_days: days }).then(({ data, error: rpcError }) => {
      if (!active) return
      if (rpcError) {
        setError(rpcError.code === 'PGRST202'
          ? 'Claude cost tracking needs the latest Spyda Supabase migration (20261222000000_claude_usage.sql).'
          : rpcError.message)
        setRows([])
        return
      }
      setRows(((data ?? []) as ClaudeCostRow[]).map(row => ({ ...row, calls: Number(row.calls) })))
    })
    return () => { active = false }
  }, [days])

  const spydaRows = rows?.filter(row => !row.own_key) ?? []
  const total = spydaRows.reduce((sum, row) => sum + Number(row.total_cost_usd), 0)
  const calls = spydaRows.reduce((sum, row) => sum + row.calls, 0)

  return (
    <section aria-labelledby="claude-costs-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="claude-costs-heading" className="font-heading text-xl font-semibold">Claude costs</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">What each Claude call really cost at Anthropic, from the token counts Claude returns, next to what Spyda charges. Calls on a user's own Claude key cost Spyda nothing and are listed separately.</p>
        </div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">Period
          <select value={days} onChange={event => setDays(Number(event.target.value))} className="h-9 rounded-lg border border-white/[0.1] bg-surface px-2 text-sm text-foreground">
            <option value={1}>Last 24 hours</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={365}>Last year</option>
          </select>
        </label>
      </div>

      {error ? <p role="alert" className="mt-5 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p> : null}

      {rows === null ? (
        <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading costs</p>
      ) : !error && rows.length === 0 ? (
        <p className="mt-6 rounded-xl border border-white/[0.08] bg-surface p-5 text-sm text-muted-foreground">No Claude calls in this period yet. Generate a motion design and its cost appears here.</p>
      ) : rows.length > 0 ? (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-white/[0.09] bg-surface p-4"><p className="text-[11px] uppercase tracking-wide text-muted-foreground">Spent at Anthropic</p><p className="mt-1 font-heading text-2xl font-semibold">{usd(total)}</p></div>
            <div className="rounded-xl border border-white/[0.09] bg-surface p-4"><p className="text-[11px] uppercase tracking-wide text-muted-foreground">Claude calls on Spyda's key</p><p className="mt-1 font-heading text-2xl font-semibold">{fmt(calls)}</p></div>
          </div>
          <div className="mt-4 overflow-x-auto rounded-xl border border-white/[0.09]">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-white/[0.03] text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-semibold">Feature</th>
                  <th className="px-4 py-3 text-right font-semibold">Calls</th>
                  <th className="px-4 py-3 text-right font-semibold">Average cost</th>
                  <th className="px-4 py-3 text-right font-semibold">Cheapest – dearest</th>
                  <th className="px-4 py-3 text-right font-semibold">Total</th>
                  <th className="px-4 py-3 text-right font-semibold">Avg tokens in / out</th>
                  <th className="px-4 py-3 text-right font-semibold">Spyda charges</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => {
                  const price = CLAUDE_FEATURE_PRICE[row.feature]
                  const charged = price?.credits != null ? price.credits / 1000 : null
                  const loss = !row.own_key && charged != null && Number(row.avg_cost_usd) > charged
                  return (
                    <tr key={`${row.feature}-${row.own_key}`} className="border-t border-white/[0.06]">
                      <td className="px-4 py-3"><span className="font-medium">{price?.label ?? row.feature}</span>{row.own_key ? <span className="ml-2 rounded-full border border-white/[0.1] px-2 py-0.5 text-[10px] text-muted-foreground">user's own key</span> : null}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{fmt(row.calls)}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">{usd(row.avg_cost_usd)}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{usd(row.min_cost_usd)} – {usd(row.max_cost_usd)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{usd(row.total_cost_usd)}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{fmt(Math.round(Number(row.avg_input_tokens)))} / {fmt(Math.round(Number(row.avg_output_tokens)))}</td>
                      <td className={`px-4 py-3 text-right tabular-nums ${loss ? 'text-destructive' : 'text-muted-foreground'}`}>{row.own_key ? '10 credits fee' : price?.credits != null ? `${fmt(price.credits)} credits (${usd(charged!)})` : '–'}{loss ? <span className="block text-[10px]">less than it costs</span> : null}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Priced at Claude Opus 5.5 and 5.6 rates: $4 per million tokens read, $20 per million written (reasoning counts as written), $5 per million cached, $0.20 per million read from cache. Motion studio stages are charged on the first run only; the two free reruns still cost Claude calls.</p>
        </>
      ) : null}
    </section>
  )
}

function TasksTab() {
  const [welcomeTasks, setWelcomeTasks] = useWelcomeTasks()

  return (
    <>
      <section aria-labelledby="welcome-tasks-heading" className="mb-8">
        <h2 id="welcome-tasks-heading" className="font-heading text-xl font-semibold">Welcome tasks</h2>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">Edit the three tasks new users complete to claim their welcome reward.</p>
        {welcomeTasks ? (
          <WelcomeTasksEditor tasks={welcomeTasks} onSaved={task =>
            setWelcomeTasks(current => current?.map(item => item.id === task.id ? task : item) ?? null)
          } />
        ) : (
          <p role="status" className="text-sm text-muted-foreground">Loading welcome tasks...</p>
        )}
      </section>
      <AdminCommunityTasks />
    </>
  )
}

function TaskReviewsTab() {
  const [loadedTasks] = useWelcomeTasks()
  const welcomeTasks = loadedTasks ?? WELCOME_TASKS
  const [claims, setClaims] = useState<AdminWelcomeRewardClaim[]>([])
  const [filter, setFilter] = useState<'pending' | 'all'>('pending')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [reviewingId, setReviewingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  /** What the welcome tasks pay, and the admin's unsaved edit of it. */
  const [rewardCredits, setRewardCredits] = useState(WELCOME_REWARD_CREDITS)
  const [rewardDraft, setRewardDraft] = useState(String(WELCOME_REWARD_CREDITS))
  const [savingReward, setSavingReward] = useState(false)
  useEffect(() => {
    let active = true
    void fetchWelcomeRewardCredits().then(value => { if (active) { setRewardCredits(value); setRewardDraft(String(value)) } })
    return () => { active = false }
  }, [])

  const saveReward = async (event: FormEvent) => {
    event.preventDefault()
    const value = Number(rewardDraft)
    if (!Number.isInteger(value) || value < 1 || value > 1_000_000) {
      setError('The reward must be a whole number of credits, from 1 to 1,000,000.')
      return
    }
    setSavingReward(true); setError(''); setNotice('')
    try {
      const saved = await adminSetWelcomeRewardCredits(value)
      setRewardCredits(saved); setRewardDraft(String(saved))
      setNotice(`New users now earn ${fmt(saved)} credits for the welcome tasks. Claims already paid keep what they got.`)
    } catch (saveError) {
      const code = saveError && typeof saveError === 'object' ? (saveError as { code?: unknown }).code : null
      setError(code === 'PGRST202'
        ? 'The reward setting is not in the database yet. Apply the latest Spyda Supabase migration (20261217000000_editable_task_rewards.sql), then try again.'
        : saveError instanceof Error ? saveError.message : 'Could not save the reward.')
    } finally { setSavingReward(false) }
  }

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const status: WelcomeRewardStatus | undefined = filter === 'pending' ? 'pending' : undefined
      setClaims(await adminListWelcomeRewardClaims(status))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load task submissions.')
    } finally {
      setLoading(false)
    }
  }, [filter])

  useEffect(() => { void load() }, [load])

  const review = async (claim: AdminWelcomeRewardClaim, approved: boolean) => {
    setReviewingId(claim.user_id)
    setError('')
    setNotice('')
    try {
      const result = await adminReviewWelcomeRewardClaim(claim.user_id, approved, notes[claim.user_id])
      setClaims(current => current
        .map(item => item.user_id === claim.user_id
          ? {
              ...item,
              status: result.status,
              admin_note: notes[claim.user_id]?.trim() || null,
              credits_awarded: approved ? rewardCredits : 0,
              reviewed_at: new Date().toISOString(),
              wallet_balance: result.user_balance,
              payout_id: result.payout_id,
            }
          : item)
        .filter(item => filter !== 'pending' || item.status === 'pending'))
      setNotice(approved
        ? `${fmt(rewardCredits)} credits awarded to ${result.recipient_email || claim.email} (${result.spyda_id || claim.spyda_id}). Wallet balance: ${fmt(result.user_balance)}. Verified X: @${result.x_handle || claim.x_handle}.`
        : `@${claim.x_handle}'s claim was returned for correction.`)
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Could not complete this review.')
    } finally {
      setReviewingId(null)
    }
  }

  return (
    <div>
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-primary"><Gift className="h-3.5 w-3.5" /> Welcome reward</div>
          <h2 className="mt-2 font-heading text-xl font-semibold">Task Reviews</h2>
          <p className="mt-1 text-sm text-muted-foreground">Verify X activity before releasing {fmt(rewardCredits)} Spyda Credits.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-white/[0.09] bg-surface p-1">
            {(['pending', 'all'] as const).map(option => (
              <button key={option} type="button" onClick={() => setFilter(option)} className={`h-8 rounded-md px-3 text-xs font-semibold capitalize transition-colors ${filter === option ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:text-foreground'}`}>{option}</button>
            ))}
          </div>
          <button type="button" onClick={() => void load()} className="spyda-glass inline-flex h-10 items-center gap-2 rounded-lg bg-surface-raised px-3 text-sm text-muted-foreground hover:text-foreground"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
        </div>
      </div>

      <form onSubmit={saveReward} className="mb-5 flex flex-col gap-3 rounded-xl border border-white/[0.09] bg-surface p-4 sm:flex-row sm:items-end">
        <label className="flex-1">
          <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Reward for new users</span>
          <span className="block text-xs leading-5 text-muted-foreground">What each person earns for completing the three welcome tasks. Changing it affects claims you approve from now on.</span>
        </label>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Coins className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" aria-hidden />
            <input type="number" min={1} max={1000000} step={1} value={rewardDraft} onChange={event => setRewardDraft(event.target.value)} aria-label="Welcome reward in credits" className="h-10 w-36 rounded-lg border border-white/[0.1] bg-background/60 pl-9 pr-3 text-sm outline-none focus:border-primary/50" />
          </div>
          <button type="submit" disabled={savingReward || Number(rewardDraft) === rewardCredits} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{savingReward ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save</button>
        </div>
      </form>

      {notice && <p role="status" className="mb-4 flex items-center gap-2 rounded-lg border border-primary/25 bg-primary/[0.06] px-4 py-3 text-sm text-primary"><CircleCheck className="h-4 w-4" />{notice}</p>}
      {error && <p role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}

      {loading ? (
        <div className="flex min-h-[280px] items-center justify-center rounded-xl border border-white/[0.08]"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : claims.length === 0 ? (
        <div className="flex min-h-[280px] flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.1] bg-surface px-6 text-center">
          <CircleCheck className="h-8 w-8 text-primary" />
          <h3 className="mt-4 font-heading text-lg font-semibold">Queue cleared</h3>
          <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">There are no {filter === 'pending' ? 'pending ' : ''}welcome reward claims to review.</p>
        </div>
      ) : (
        <div className="grid gap-4">
          {claims.map(claim => {
            const pending = claim.status === 'pending'
            const busy = reviewingId === claim.user_id
            return (
              <article key={claim.user_id} className="overflow-hidden rounded-xl border border-white/[0.09] bg-surface">
                <div className="grid gap-5 border-b border-white/[0.07] p-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-heading text-base font-semibold">{claim.email}</h3>
                      <span className={`rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${claim.status === 'approved' ? 'border-primary/25 bg-primary/10 text-primary' : claim.status === 'rejected' ? 'border-destructive/25 bg-destructive/10 text-destructive' : 'border-[#8bd3ff]/25 bg-[#8bd3ff]/10 text-[#8bd3ff]'}`}>{claim.status}</span>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground"><span className="font-mono text-primary/80">{claim.spyda_id}</span> <span className="mx-1 text-white/20">/</span> X verification: <span className="font-semibold text-foreground">@{claim.x_handle}</span></p>
                    <p className="mt-1 text-[11px] text-muted-foreground">Wallet balance: {claim.wallet_balance === null ? 'Unavailable' : `${fmt(claim.wallet_balance)} credits`}{claim.payout_id ? ` / Receipt ${claim.payout_id.slice(0, 8)}` : ''}</p>
                    <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground"><Clock3 className="h-3.5 w-3.5" /> Submitted {claim.submitted_at ? new Date(claim.submitted_at).toLocaleString() : 'recently'}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a href={`https://x.com/${claim.x_handle}`} target="_blank" rel="noreferrer" className="spyda-glass inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold hover:bg-white/[0.05]"><AtSign className="h-3.5 w-3.5" /> Open profile <ExternalLink className="h-3 w-3" /></a>
                    <a href={welcomeTasks.find(task => task.id === 'repost_pinned')?.url || SPYDA_PINNED_POST_URL} target="_blank" rel="noreferrer" className="spyda-glass inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold hover:bg-white/[0.05]"><Repeat2 className="h-3.5 w-3.5" /> Open post <ExternalLink className="h-3 w-3" /></a>
                  </div>
                </div>

                <div className="p-5">
                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      [welcomeTasks[0].title, claim.follow_spyda],
                      [welcomeTasks[1].title, claim.repost_pinned],
                      [welcomeTasks[2].title, claim.follow_vice],
                    ].map(([label, complete]) => (
                      <div key={String(label)} className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-black/15 px-3 py-3 text-xs">{complete ? <Check className="h-4 w-4 text-primary" /> : <XCircle className="h-4 w-4 text-destructive" />}{String(label)}</div>
                    ))}
                  </div>

                  {pending ? (
                    <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
                      <label className="block">
                        <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Review note</span>
                        <input value={notes[claim.user_id] ?? ''} onChange={event => setNotes(current => ({ ...current, [claim.user_id]: event.target.value }))} maxLength={240} placeholder="Optional for approval; recommended when rejecting" className="h-11 w-full rounded-lg border border-white/[0.1] bg-background/60 px-3 text-sm outline-none focus:border-primary/50" />
                      </label>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => void review(claim, false)} disabled={busy} className="spyda-glass inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-destructive/[0.06] px-4 text-sm font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"><XCircle className="h-4 w-4" /> Reject</button>
                        <button type="button" onClick={() => void review(claim, true)} disabled={busy} className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gift className="h-4 w-4" />} Approve + send {WELCOME_REWARD_CREDITS}</button>
                      </div>
                    </div>
                  ) : claim.status === 'approved' && !claim.payout_id ? (
                    <p className="mt-4 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-4 py-3 text-xs leading-5 text-amber-200"><span className="font-semibold">Payout receipt not found.</span> Check this Spyda Wallet ID in Users and its wallet activity before sending a one-time {fmt(claim.credits_awarded || rewardCredits)}-credit compensation.</p>
                  ) : claim.admin_note ? (
                    <p className="mt-4 rounded-lg border border-white/[0.07] bg-black/15 px-4 py-3 text-xs leading-5 text-muted-foreground"><span className="font-semibold text-foreground">Admin note:</span> {claim.admin_note}</p>
                  ) : null}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function Admin() {
  const { user, loading, signOut } = useAuth()
  const [tab, setTab] = useState<TabId>('overview')

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    )
  }

  // The local dev preview shows the Feedback tab with sample notes, never live data.
  const preview = !user && devPreviewEnabled()
  if (!preview && (!user || !isAdminEmail(user.email))) {
    // A signed-in non-admin is shown the login gate with a clear message.
    return <AdminLogin />
  }

  const tabs: { id: TabId; label: string; icon: ElementType }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'coupons', label: 'Coupons', icon: Ticket },
    { id: 'users', label: 'Users', icon: UsersIcon },
    { id: 'task-reviews', label: 'Task Reviews', icon: Gift },
    { id: 'tasks', label: 'Tasks', icon: Gift },
    { id: 'claude-costs', label: 'Claude costs', icon: Coins },
    { id: 'feedback', label: 'Feedback', icon: MessageSquareText },
    { id: 'beta', label: 'Beta program', icon: Award },
  ]

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b border-white/[0.08] bg-[#060608]/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <SpydaMark className="h-9 w-9 text-sm" />
            <div>
              <p className="font-heading text-sm font-semibold leading-none">Spyda Admin</p>
              <p className="mt-1 text-xs text-muted-foreground">{user?.email ?? 'Local preview'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <AdminNotificationCenter onNavigate={setTab} />
            <Link to="/workspace" className="spyda-glass hidden h-9 items-center rounded-lg bg-surface-raised px-3 text-sm text-muted-foreground hover:text-foreground sm:inline-flex">
              Workspace
            </Link>
            <button onClick={() => signOut()} className="spyda-glass inline-flex h-9 items-center gap-2 rounded-lg bg-surface-raised px-3 text-sm text-muted-foreground hover:text-foreground">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 sm:py-8">
        <nav className="mb-7 flex gap-1 overflow-x-auto rounded-xl border border-white/[0.08] bg-surface p-1">
          {tabs.map(t => {
            const active = tab === t.id
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors ${active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <t.icon className="h-4 w-4" /> {t.label}
              </button>
            )
          })}
        </nav>

        {tab === 'overview' && <OverviewTab />}
        {tab === 'coupons' && <CouponsTab />}
        {tab === 'users' && <UsersTab />}
        {tab === 'task-reviews' && <TaskReviewsTab />}
        {tab === 'tasks' && <TasksTab />}
        {tab === 'claude-costs' && <ClaudeCostsTab />}
        {tab === 'feedback' && <AdminFeedback preview={preview} />}
        {tab === 'beta' && <AdminBeta preview={preview} />}
      </div>
    </div>
  )
}
