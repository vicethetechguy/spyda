import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { ChevronRight } from './ui/icons'

/**
 * Back and forward through the pages you visited, like a browser's arrows.
 * Phones and the installed app have no browser bar, so every tool shows these.
 *
 * React Router numbers each history entry (`history.state.idx`). Going back is
 * possible above entry 0; going forward only up to the furthest entry reached
 * since the last new page, which is kept per tab in sessionStorage.
 */
const FURTHEST = 'spyda.history.furthest'

function entryIndex(): number {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx
  return typeof idx === 'number' ? idx : 0
}

function readFurthest(): number {
  const value = Number(sessionStorage.getItem(FURTHEST))
  return Number.isFinite(value) ? value : 0
}

/** True on the first render after typing an address or following an outside link. */
let freshLoad = (() => {
  const entry = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
  return !entry || entry.type === 'navigate'
})()

/** The Navigation API knows for sure (Chrome, Edge, Android); others fall back to counting. */
function browserCanGoForward(): boolean | undefined {
  const nav = (window as { navigation?: { canGoForward?: boolean } }).navigation
  return typeof nav?.canGoForward === 'boolean' ? nav.canGoForward : undefined
}

export function useHistoryPosition() {
  const location = useLocation()
  const type = useNavigationType()
  const [state, setState] = useState(() => ({ index: entryIndex(), forward: false }))

  useEffect(() => {
    const index = entryIndex()
    // A new page drops everything that was ahead of it, as in a browser.
    const furthest = type === 'PUSH' || freshLoad ? index : Math.max(readFurthest(), index)
    freshLoad = false
    try { sessionStorage.setItem(FURTHEST, String(furthest)) } catch { /* private mode: still works for this page */ }
    setState({ index, forward: browserCanGoForward() ?? furthest > index })
  }, [location.key, type])

  return { canGoBack: state.index > 0, canGoForward: state.forward }
}

const button = 'flex h-8 w-7 shrink-0 items-center justify-center rounded-md text-foreground/80 hover:bg-white/[0.08] hover:text-foreground disabled:pointer-events-none disabled:opacity-30 sm:w-8'

export default function HistoryNav({ className = '' }: { className?: string }) {
  const navigate = useNavigate()
  const { canGoBack, canGoForward } = useHistoryPosition()
  return (
    <div className={`flex shrink-0 items-center ${className}`} role="group" aria-label="Page history">
      <button type="button" onClick={() => navigate(-1)} disabled={!canGoBack} aria-label="Go back" title="Go back" className={button}>
        <ChevronRight className="h-4 w-4 rotate-180" />
      </button>
      <button type="button" onClick={() => navigate(1)} disabled={!canGoForward} aria-label="Go forward" title="Go forward" className={button}>
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  )
}
