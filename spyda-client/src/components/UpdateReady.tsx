import { useEffect, useRef, useState } from 'react'
import { findUpdate } from '../lib/app-update'
import { Loader2, X } from './ui/icons'

const CHECK_EVERY = 5 * 60_000
/** Coming back to the window checks too, but not more often than this. */
const CHECK_GAP = 60_000
/** The slowest editor saves 0.8s after the last change. */
const SAVE_TIME = 1200

/**
 * A small card that appears when a new version of Spyda is live, most useful in
 * the installed app, which can stay open for days. It never reloads by itself.
 */
export default function UpdateReady() {
  const [version, setVersion] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [reloading, setReloading] = useState(false)
  const lastCheck = useRef(0)

  useEffect(() => {
    if (!import.meta.env.PROD) return
    let active = true
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastCheck.current < CHECK_GAP) return
      lastCheck.current = Date.now()
      const found = await findUpdate()
      if (active) setVersion(found)
    }
    // This page has only just loaded, so the first check can wait.
    lastCheck.current = Date.now()
    const timer = window.setInterval(() => void check(), CHECK_EVERY)
    const onReturn = () => void check()
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('focus', onReturn)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('focus', onReturn)
    }
  }, [])

  if (!version || (version === dismissed && !reloading)) return null

  const reload = () => {
    setReloading(true)
    window.setTimeout(() => {
      window.location.reload()
      // Still here: an editor asked first and the answer was to stay.
      window.setTimeout(() => setReloading(false), 1000)
    }, SAVE_TIME)
  }

  return (
    <aside
      role="status"
      className="card-in fixed inset-x-3 bottom-20 z-[70] flex items-center gap-3 rounded-2xl bg-[#121314]/95 p-3 text-foreground shadow-[0_18px_50px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl sm:left-auto sm:right-5 sm:w-[340px]"
    >
      <img src="/assets/spyda-icon-192.png" alt="" width={36} height={36} className="h-9 w-9 flex-none rounded-[10px]" />
      <div className="min-w-0 flex-1">
        <b className="block font-heading text-[13px] font-bold tracking-tight">Update ready</b>
        <p className="text-[11px] leading-[1.4] text-muted-foreground">{reloading ? 'Saving your work first…' : 'A new version is out.'}</p>
      </div>
      <button type="button" onClick={reload} disabled={reloading} className="inline-flex h-9 flex-none items-center gap-1.5 rounded-full bg-primary px-4 text-[12px] font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60">
        {reloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}Reload
      </button>
      <button type="button" onClick={() => setDismissed(version)} disabled={reloading} aria-label="Not now" title="Not now" className="flex h-8 w-8 flex-none items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground">
        <X className="h-4 w-4" />
      </button>
    </aside>
  )
}
