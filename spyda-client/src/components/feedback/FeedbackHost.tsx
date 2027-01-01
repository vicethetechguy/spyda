import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../../lib/AuthContext'
import { devPreviewEnabled } from '../../lib/dev-preview'
import { controlLabel, feedbackArea, isFeedbackKey, sendFeedback, type FeedbackKind } from '../../lib/feedback'
import { AlertTriangle, Check, Info, Loader2, MessageSquareText, Send, Sparkles, Star, X } from '../ui/icons'

/**
 * Beta feedback, one key away: F anywhere in the signed-in app opens a small box
 * that already knows the page and the last control the tester used.
 */

const KINDS: { id: FeedbackKind; label: string; icon: typeof Sparkles; tint: string }[] = [
  { id: 'idea', label: 'Idea', icon: Sparkles, tint: 'text-[#9dfab0]' },
  { id: 'bug', label: 'Bug', icon: AlertTriangle, tint: 'text-[#ffab84]' },
  { id: 'confusing', label: 'Confusing', icon: Info, tint: 'text-[#8ec5ff]' },
  { id: 'love', label: 'Love it', icon: Star, tint: 'text-[#ffd36e]' },
]

const PLACEHOLDER: Record<FeedbackKind, string> = {
  idea: 'What would make this better?',
  bug: 'What happened, and what did you expect?',
  confusing: 'What were you trying to do?',
  love: 'What worked well for you?',
}

const MOODS = ['Frustrated', 'Meh', 'Okay', 'Good', 'Delighted']
const HINT_KEY = 'spyda.feedbackHintSeen'
const TAB_KEY = 'spyda.feedbackTabTop'

/** Phones and tablets have no F key, so they get a tab on the right edge. */
function useTouchScreen() {
  const query = '(pointer: coarse)'
  const [touch, setTouch] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches)
  useEffect(() => {
    const media = window.matchMedia?.(query)
    if (!media) return
    const update = () => setTouch(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return touch
}

/**
 * The edge tab. A tap opens feedback; dragging it up or down moves it out of
 * the way of whatever is underneath, and the spot is remembered.
 */
function FeedbackEdgeTab({ onOpen }: { onOpen: () => void }) {
  const [top, setTop] = useState(() => {
    try { const saved = Number(localStorage.getItem(TAB_KEY)); return saved >= 10 && saved <= 90 ? saved : 62 } catch { return 62 }
  })
  const drag = useRef<{ y: number; top: number; moved: boolean } | null>(null)
  return (
    <button
      type="button"
      aria-label="Send feedback"
      data-feedback-ignore
      onPointerDown={event => {
        drag.current = { y: event.clientY, top, moved: false }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={event => {
        const state = drag.current
        if (!state) return
        const dy = event.clientY - state.y
        if (!state.moved && Math.abs(dy) < 6) return
        state.moved = true
        setTop(Math.min(90, Math.max(10, state.top + (dy / window.innerHeight) * 100)))
      }}
      onPointerUp={() => {
        const state = drag.current
        drag.current = null
        if (!state) return
        if (state.moved) { try { localStorage.setItem(TAB_KEY, String(Math.round(top))) } catch { /* ignore */ } }
        else onOpen()
      }}
      onPointerCancel={() => { drag.current = null }}
      style={{ top: `${top}%` }}
      className="feedback-tab spyda-glass fixed right-0 z-[85] flex -translate-y-1/2 touch-none select-none flex-col items-center gap-1.5 rounded-l-2xl border-r-0 bg-[linear-gradient(180deg,#0f7a59_0%,#0a4a37_100%)] px-1.5 py-3 text-white shadow-[-8px_10px_30px_rgba(0,0,0,0.45)] active:brightness-110"
    >
      <MessageSquareText className="h-4 w-4" />
      <span className="text-[10px] font-semibold tracking-[0.08em] [writing-mode:vertical-rl] rotate-180">Feedback</span>
    </button>
  )
}

export function FeedbackHost() {
  const { user: account } = useAuth()
  const location = useLocation()
  // Signed-in testers only; the local dev preview stands in for a sign-in.
  // Not over the sign-in page, where a code or a new password may still be due.
  const user = location.pathname === '/auth' ? null : account ?? (devPreviewEnabled() ? 'preview' : null)
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<FeedbackKind>('idea')
  const [mood, setMood] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [snapshot, setSnapshot] = useState({ area: '', tool: '', path: '' })
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState('')
  const [hint, setHint] = useState(false)
  const touch = useTouchScreen()
  const lastControl = useRef('')
  const restoreFocus = useRef<HTMLElement | null>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)

  // Remember the last control the tester pressed: that is "the tool they are using".
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      const label = controlLabel(event.target)
      if (label) lastControl.current = label
    }
    window.addEventListener('pointerdown', onPointer, true)
    return () => window.removeEventListener('pointerdown', onPointer, true)
  }, [])

  const openBox = useCallback(() => {
    restoreFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setSnapshot({ area: feedbackArea(location.pathname), tool: lastControl.current, path: location.pathname + location.search })
    setState('idle')
    setError('')
    setOpen(true)
    setHint(false)
    try { localStorage.setItem(HINT_KEY, '1') } catch { /* private mode */ }
  }, [location.pathname, location.search])

  const close = useCallback(() => {
    setOpen(false)
    restoreFocus.current?.focus?.()
  }, [])

  useEffect(() => {
    if (!user) return
    const onKey = (event: KeyboardEvent) => {
      if (open || event.defaultPrevented || !isFeedbackKey(event)) return
      // Another dialog is up (a menu, a confirm): F belongs to it.
      if (document.querySelector('[role="dialog"][aria-modal="true"]:not([data-feedback-box])')) return
      event.preventDefault()
      openBox()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, openBox, user])

  // A one-time nudge so testers learn the key.
  useEffect(() => {
    if (!user) return
    let seen = false
    try { seen = localStorage.getItem(HINT_KEY) === '1' } catch { seen = true }
    if (seen) return
    const show = window.setTimeout(() => setHint(true), 2500)
    const hide = window.setTimeout(() => { setHint(false); try { localStorage.setItem(HINT_KEY, '1') } catch { /* ignore */ } }, 12_500)
    return () => { window.clearTimeout(show); window.clearTimeout(hide) }
  }, [user])

  useEffect(() => {
    if (open) requestAnimationFrame(() => textRef.current?.focus())
  }, [open])

  // Any menu or page can open feedback with: window.dispatchEvent(new Event('spyda:feedback')).
  useEffect(() => {
    if (!user) return
    const onRequest = () => { if (!open) openBox() }
    window.addEventListener('spyda:feedback', onRequest)
    return () => window.removeEventListener('spyda:feedback', onRequest)
  }, [open, openBox, user])

  useEffect(() => {
    if (state !== 'sent') return
    const timer = window.setTimeout(() => { close(); setState('idle') }, 1600)
    return () => window.clearTimeout(timer)
  }, [state, close])

  const submit = async () => {
    if (state === 'sending') return
    if (!message.trim()) { setError('Write a few words first.'); textRef.current?.focus(); return }
    setState('sending')
    setError('')
    try {
      await sendFeedback({ kind, mood, message, ...snapshot })
      setState('sent')
      setMessage('')
      setMood(null)
      setKind('idea')
    } catch (sendError) {
      setState('idle')
      setError(sendError instanceof Error ? sendError.message : 'Your feedback could not be sent.')
    }
  }

  if (!user) return null

  const where = [snapshot.area, snapshot.tool].filter(Boolean).join(' · ')

  return createPortal(
    <>
      {hint && !open ? (
        <button
          type="button"
          onClick={openBox}
          className="feedback-hint spyda-glass fixed inset-x-0 bottom-20 z-[90] mx-auto flex w-fit sm:left-auto sm:right-5 sm:mx-0 max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-full bg-[#0b1310]/90 py-2 pl-2 pr-4 text-[12px] text-white/80 shadow-[0_18px_50px_rgba(0,0,0,0.55)] backdrop-blur-xl animate-fade-in"
        >
          {touch ? (
            <span className="grid h-6 w-6 place-items-center rounded-full bg-primary/20 text-primary"><MessageSquareText className="h-3.5 w-3.5" /></span>
          ) : (
            <kbd className="grid h-6 w-6 place-items-center rounded-md border border-white/20 bg-white/[0.08] font-mono text-[11px] font-semibold text-white shadow-[inset_0_-1px_0_rgba(255,255,255,0.08)]">F</kbd>
          )}
          {touch ? 'Beta tester? Tap Feedback on the right edge anytime' : 'Beta tester? Press F anytime to send feedback'}
        </button>
      ) : null}

      {touch && !open ? <FeedbackEdgeTab onOpen={openBox} /> : null}

      {open ? (
        <div className="fixed inset-0 z-[95] flex items-end justify-center p-3 sm:items-end sm:justify-end sm:p-6" onPointerDown={event => { if (event.target === event.currentTarget) close() }}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px] sm:bg-transparent sm:backdrop-blur-0" aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="feedback-title"
            data-feedback-box
            onKeyDown={event => {
              event.stopPropagation()
              if (event.key === 'Escape') { event.preventDefault(); close() }
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submit() }
            }}
            className="relative w-full max-w-[400px] overflow-hidden rounded-[22px] border border-white/[0.1] bg-[linear-gradient(180deg,#0f1a16_0%,#0a0f0d_60%,#08090a_100%)] shadow-[0_30px_90px_rgba(0,0,0,0.7)] animate-[feedback-in_220ms_cubic-bezier(0.22,1,0.36,1)]"
          >
            <span aria-hidden="true" className="pointer-events-none absolute -top-24 right-[-30%] h-48 w-[80%] rounded-full bg-primary/20 blur-3xl" />

            {state === 'sent' ? (
              <div className="relative flex flex-col items-center px-6 py-10 text-center">
                <span className="grid h-12 w-12 place-items-center rounded-full bg-primary/15 text-primary ring-1 ring-primary/30"><Check className="h-6 w-6" strokeWidth={2.4} /></span>
                <p className="mt-4 font-heading text-[15px] font-semibold text-white">Thank you</p>
                <p className="mt-1 text-[12px] text-white/55">Your feedback went straight to the Spyda team.</p>
              </div>
            ) : (
              <div className="relative p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/[0.12] text-primary ring-1 ring-primary/25"><MessageSquareText className="h-[18px] w-[18px]" /></span>
                  <div className="min-w-0 flex-1">
                    <p id="feedback-title" className="font-heading text-[15px] font-semibold text-white">Quick feedback</p>
                    <p className="mt-0.5 truncate text-[11px] text-white/50" title={where}>
                      {where ? <>About <span className="text-white/75">{where}</span></> : 'Tell us about what you are doing'}
                    </p>
                  </div>
                  <button type="button" onClick={close} aria-label="Close feedback" className="-mr-1 -mt-1 grid h-8 w-8 place-items-center rounded-lg text-white/50 transition-colors hover:bg-white/[0.06] hover:text-white">
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div role="radiogroup" aria-label="Kind of feedback" className="mt-4 grid grid-cols-4 gap-1.5">
                  {KINDS.map(({ id, label, icon: Icon, tint }) => {
                    const chosen = kind === id
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={chosen}
                        onClick={() => setKind(id)}
                        className={`spyda-glass flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-medium transition-[background-color,color,transform] active:scale-[0.97] ${chosen ?'bg-primary/[0.1] text-white':'text-white/60 hover:bg-white/[0.05] hover:text-white/85'}`}
                      >
                        <Icon className={`h-4 w-4 ${chosen ? tint : ''}`} />
                        {label}
                      </button>
                    )
                  })}
                </div>

                <textarea
                  ref={textRef}
                  value={message}
                  onChange={event => { setMessage(event.target.value); if (error) setError('') }}
                  placeholder={PLACEHOLDER[kind]}
                  rows={4}
                  maxLength={4000}
                  aria-label="Your feedback"
                  className="mt-3 block w-full resize-none rounded-xl border border-white/[0.08] bg-black/30 px-3.5 py-3 text-[13px] leading-5 text-white outline-none transition-colors placeholder:text-white/30 focus:border-primary/50 focus:bg-black/40"
                />

                <div className="mt-3 flex items-center justify-between gap-3">
                  <div role="radiogroup" aria-label="How do you feel about it?" className="flex items-center gap-1">
                    {MOODS.map((label, index) => {
                      const value = index + 1
                      const chosen = mood === value
                      return (
                        <button
                          key={label}
                          type="button"
                          role="radio"
                          aria-checked={chosen}
                          aria-label={label}
                          title={label}
                          onClick={() => setMood(chosen ? null : value)}
                          className={`h-2.5 rounded-full transition-all ${chosen ? 'w-6 bg-primary' : mood && value < mood ? 'w-2.5 bg-primary/50' : 'w-2.5 bg-white/15 hover:bg-white/35'}`}
                        />
                      )
                    })}
                    <span className="ml-1.5 text-[10px] text-white/45">{mood ? MOODS[mood - 1] : 'How does it feel?'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void submit()}
                    disabled={state === 'sending'}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-[12px] font-semibold text-primary-foreground shadow-[0_8px_24px_rgba(34,197,94,0.25)] transition-[transform,opacity] hover:opacity-95 active:scale-[0.97] disabled:opacity-60"
                  >
                    {state === 'sending' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    Send
                  </button>
                </div>

                {error ? <p role="alert" className="mt-2.5 text-[11px] text-amber-300">{error}</p> : null}
                <p className="mt-3 hidden text-[10px] text-white/30 [@media(pointer:fine)]:block"><kbd className="font-mono">Ctrl</kbd> + <kbd className="font-mono">Enter</kbd> to send · <kbd className="font-mono">Esc</kbd> to close</p>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>,
    document.body,
  )
}
