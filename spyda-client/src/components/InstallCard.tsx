import { useEffect, useState } from 'react'
import { Share, X } from './ui/icons'
import {
  INSTALL_AVAILABLE_EVENT,
  INSTALL_COMPLETED_EVENT,
  clearInstallPrompt,
  getInstallPrompt,
} from '../lib/pwa-install'

/** Fired by the sidebar's "Install app" button to bring the card up on demand. */
export const OPEN_INSTALL_CARD_EVENT = 'spyda-open-install-card'

export function openInstallCard() {
  window.dispatchEvent(new CustomEvent(OPEN_INSTALL_CARD_EVENT))
}

const DISMISS_KEY = 'spyda.installDismissedAt'
const DISMISS_FOR = 14 * 24 * 60 * 60 * 1000
const SHOW_AFTER = 2500

function recentlyDismissed() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY))
    return Number.isFinite(at) && at > 0 && Date.now() - at < DISMISS_FOR
  } catch {
    return false
  }
}

export function isStandalone() {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches
    || (window.navigator as unknown as { standalone?: boolean }).standalone === true
}

function isIos() {
  const ua = navigator.userAgent
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
}

/** A computer rather than a phone or tablet. */
function isDesktop() {
  return window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false
}

type Mode = 'hidden' | 'install' | 'ios' | 'manual'

/**
 * A small card that slides up from the bottom offering to install Spyda as an
 * app. It appears on its own a moment after load when the browser can install
 * (Chrome, Edge, Samsung: the native prompt; iPhone and iPad: Add to Home
 * Screen steps), and whenever the sidebar's "Install app" button is pressed.
 * Closing it keeps it from popping up on its own for 14 days.
 */
export default function InstallCard() {
  const [mode, setMode] = useState<Mode>('hidden')
  const [installing, setInstalling] = useState(false)

  useEffect(() => {
    if (isStandalone()) return
    let timer = 0
    const offer = () => {
      if (recentlyDismissed()) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (getInstallPrompt()) setMode(current => (current === 'hidden' ? 'install' : current))
        else if (isIos()) setMode(current => (current === 'hidden' ? 'ios' : current))
      }, SHOW_AFTER)
    }
    const onOpen = () => setMode(getInstallPrompt() ? 'install' : isIos() ? 'ios' : 'manual')
    const onInstalled = () => setMode('hidden')

    if (getInstallPrompt() || isIos()) offer()
    window.addEventListener(INSTALL_AVAILABLE_EVENT, offer)
    window.addEventListener(INSTALL_COMPLETED_EVENT, onInstalled)
    window.addEventListener(OPEN_INSTALL_CARD_EVENT, onOpen)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener(INSTALL_AVAILABLE_EVENT, offer)
      window.removeEventListener(INSTALL_COMPLETED_EVENT, onInstalled)
      window.removeEventListener(OPEN_INSTALL_CARD_EVENT, onOpen)
    }
  }, [])

  useEffect(() => {
    if (mode === 'hidden') return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode])

  function dismiss() {
    setMode('hidden')
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())) } catch { /* storage blocked */ }
  }

  const install = async () => {
    const prompt = getInstallPrompt()
    if (!prompt) { setMode(isIos() ? 'ios' : 'manual'); return }
    setInstalling(true)
    try {
      await prompt.prompt()
      const { outcome } = await prompt.userChoice.catch(() => ({ outcome: 'dismissed' as const }))
      clearInstallPrompt()
      if (outcome === 'accepted') setMode('hidden')
      else dismiss()
    } finally {
      setInstalling(false)
    }
  }

  if (mode === 'hidden') return null

  return (
    <aside
      role="dialog"
      aria-labelledby="spyda-install-title"
      aria-describedby="spyda-install-copy"
      className="spyda-install-card fixed bottom-[max(16px,env(safe-area-inset-bottom))] left-1/2 z-[70] flex w-[min(440px,calc(100%-24px))] -translate-x-1/2 items-center gap-3.5 rounded-[22px] border border-white/[0.08] bg-[#121314]/95 p-3 text-foreground shadow-[0_18px_50px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl backdrop-saturate-150"
    >
      <img src="/assets/spyda-icon-192.png" alt="" width={48} height={48} className="h-12 w-12 flex-none rounded-xl" />
      <div className="min-w-0 flex-1">
        <b id="spyda-install-title" className="block whitespace-nowrap font-heading text-sm font-bold tracking-tight">Get the Spyda app</b>
        <p id="spyda-install-copy" className="mt-0.5 text-[11.5px] leading-[1.45] text-muted-foreground">
          {mode === 'ios' ? (
            <>Tap <Share className="inline h-3.5 w-3.5 -translate-y-px text-foreground" /> Share, then <strong className="font-semibold text-foreground">Add to Home Screen</strong>.</>
          ) : mode === 'manual' && isDesktop() ? (
            <>In Chrome or Edge, click the <strong className="font-semibold text-foreground">install icon</strong> at the right of the address bar.</>
          ) : mode === 'manual' ? (
            <>Open your browser menu (⋮) and choose <strong className="font-semibold text-foreground">Install app</strong> or <strong className="font-semibold text-foreground">Add to Home screen</strong>.</>
          ) : (
            isDesktop()
              ? 'Install Spyda on this computer. It opens in its own window, from your desktop or Start menu.'
              : 'Install Spyda for a full-screen app that opens straight from your home screen.'
          )}
        </p>
      </div>
      {mode === 'install' && (
        <button
          type="button"
          onClick={() => void install()}
          disabled={installing}
          className="min-h-10 flex-none rounded-full bg-primary px-[18px] text-[13px] font-bold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-60"
        >
          Install
        </button>
      )}
      <button
        type="button"
        onClick={dismiss}
        aria-label="Not now"
        className="flex h-9 w-9 flex-none items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </aside>
  )
}
