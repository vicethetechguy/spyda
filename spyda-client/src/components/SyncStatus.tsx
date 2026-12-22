import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useSyncStatus, type SyncStatus as Status } from '../lib/sync/status'
import SpydaSplash from './SpydaSplash'
import { Loader2, RefreshCw, X } from './ui/icons'

/** Where the person's projects are: on their way to the account, or safely in it. Press to sync now. */

function words({ state, done, total, tooBig }: Status) {
  if (state === 'syncing') return { label: total && total > 3 && (done ?? 0) < total ? `Syncing ${done} of ${total}` : 'Syncing', title: 'Your projects are being matched with your account' }
  if (state === 'offline') return { label: 'Not synced', title: 'Spyda cannot reach your account right now. Your work is saved on this device and will sync by itself. Press to try again.' }
  if (state === 'partly') return { label: 'Some not synced', title: 'Some projects could not be matched with your account. They are saved on this device. Press to try again.' }
  if (tooBig) return { label: 'Synced', title: `Your projects are in your account. ${tooBig === 1 ? 'One project has' : `${tooBig} projects have`} a file that is over 50 MB or did not fit in your 2 GB; that file stays on this device.` }
  return { label: 'Synced', title: 'Your projects are in your account. Sign in on any device to open them.' }
}

export default function SyncStatus({ className = '' }: { className?: string }) {
  const status = useSyncStatus()
  if (status.state === 'off') return null
  const { label, title } = words(status)
  const bad = status.state === 'offline' || status.state === 'partly'
  return (
    <button
      type="button"
      onClick={() => { void import('../lib/sync').then(({ syncNow }) => syncNow()) }}
      title={title}
      aria-label={`${label}. ${title}`}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground ${className}`}
    >
      {status.state === 'syncing'
        ? <Loader2 className="h-3 w-3 animate-spin text-primary" aria-hidden />
        : <span className={`h-1.5 w-1.5 rounded-full ${bad ? 'bg-amber-300' : 'bg-primary'}`} />}
      <span className={bad ? '' : 'hidden sm:inline'}>{label}</span>
    </button>
  )
}

const PAGE_KIND: Record<string, string> = { editor: 'flyer', studio: 'studio', docs: 'drive', sheets: 'drive', video: 'video' }

/** The project on this screen was changed on another device: offers that version instead of swapping it under the person. */
export function NewerElsewhere() {
  const { newer } = useSyncStatus()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [dismissed, setDismissed] = useState('')
  const [, page, id] = pathname.split('/')
  const kind = PAGE_KIND[page]
  const key = newer?.find(item => item.startsWith(`${kind}:`) && (page === 'video' || page === 'editor' || item === `${kind}:${decodeURIComponent(id ?? '')}`))
  useEffect(() => setDismissed(''), [pathname])
  if (!kind || !key || dismissed === key) return null
  return (
    <aside role="status" className="card-in fixed inset-x-3 bottom-20 z-[70] flex items-center gap-3 rounded-2xl bg-[#121314]/95 p-3 pl-4 text-foreground shadow-[0_18px_50px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl sm:left-auto sm:right-5 sm:w-[360px]">
      <div className="min-w-0 flex-1">
        <b className="block font-heading text-[13px] font-bold tracking-tight">Changed on another device</b>
        <p className="text-[11px] leading-[1.4] text-muted-foreground">Open the latest version. If you keep editing this one, both are kept.</p>
      </div>
      <button type="button" onClick={() => navigate(`/latest?to=${encodeURIComponent(pathname)}`, { replace: true })} className="inline-flex h-9 flex-none items-center gap-1.5 rounded-full bg-primary px-4 text-[12px] font-bold text-primary-foreground transition-colors hover:bg-primary/90">
        <RefreshCw className="h-3.5 w-3.5" aria-hidden />Open latest
      </button>
      <button type="button" onClick={() => setDismissed(key)} aria-label="Not now" title="Not now" className="flex h-8 w-8 flex-none items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"><X className="h-4 w-4" /></button>
    </aside>
  )
}

/** A stop between closing a project and opening its latest version: nothing is open here, so it can be replaced. */
export function OpenLatest() {
  const navigate = useNavigate()
  const { search } = useLocation()
  useEffect(() => {
    const asked = new URLSearchParams(search).get('to') ?? ''
    // Only Spyda's own project pages.
    const to = /^\/(editor|studio|docs|sheets)\/[^/]+$|^\/video$/.test(asked) ? asked : '/workspace'
    let active = true
    const work = async () => {
      // The page that just closed saves its last change first.
      await new Promise(done => window.setTimeout(done, 400))
      await import('../lib/sync').then(({ syncNow }) => syncNow())
    }
    void Promise.race([work(), new Promise(done => window.setTimeout(done, 15_000))]).catch(() => undefined)
      .then(() => { if (active) navigate(to, { replace: true }) })
    return () => { active = false }
  }, [navigate, search])
  return <SpydaSplash message="Getting the latest version" />
}
