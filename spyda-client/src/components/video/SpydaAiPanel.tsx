import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import BrandMark from '../brand/BrandMark'
import BrandMentionMenu from '../brand/BrandMentionMenu'
import { ArrowUp, Check, CheckCheck, Undo2, X } from '../ui/icons'
import { supabase } from '../../lib/supabase'

/**
 * Spyda AI's chat, shared by every page of the video studio: a messenger
 * with the Spyda AI logo on its replies and your profile picture on yours,
 * plan cards with Apply / Undo, a typing bubble while Claude works and the
 * composer. Cut and Edit use the header and frame; the other pages use the
 * whole chat (SpydaAiChat).
 */

/* ── who is talking ──────────────────────────────────────────────── */

type Me = { name: string; avatar: string | null }
let meCache: Promise<Me | null> | null = null

/** The signed-in person's name and profile picture, read once per visit. */
function loadMe(): Promise<Me | null> {
  meCache ??= (async () => {
    const { data } = await supabase.auth.getSession()
    const user = data.session?.user
    if (!user) return null
    const fallback = String(user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || 'You')
    try {
      const { data: profile } = await supabase.from('profiles').select('avatar_url, display_name').eq('id', user.id).single()
      return { name: String(profile?.display_name || fallback), avatar: profile?.avatar_url || user.user_metadata?.avatar_url || null }
    } catch {
      return { name: fallback, avatar: user.user_metadata?.avatar_url || null }
    }
  })()
  return meCache
}

function useMe() {
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    void loadMe().then(value => { if (live) setMe(value) })
    const { data } = supabase.auth.onAuthStateChange(() => { meCache = null; void loadMe().then(value => { if (live) setMe(value) }) })
    return () => { live = false; data.subscription.unsubscribe() }
  }, [])
  return me
}

/**
 * Spyda AI's face: the 3D Spyda logo (liquid metal), with no disc behind it.
 * Animated marks each hold a WebGL context, so only the header, the newest
 * reply and the typing bubble animate; older replies show the mark still.
 */
export function SpydaAvatar({ size = 32, busy = false, animated = true }: { size?: number; busy?: boolean; animated?: boolean; online?: boolean }) {
  return (
    <span aria-hidden className={`spyda-avatar relative inline-flex shrink-0 items-center justify-center ${busy ? 'spyda-avatar--busy' : ''}`} style={{ width: size, height: size }}>
      <span className="spyda-avatar-glow pointer-events-none absolute inset-[12%] rounded-full bg-primary/25 blur-md" />
      <BrandMark size={size} animated={animated} className="relative" />
    </span>
  )
}

/** Your face: your profile picture, or your initials. */
function MeAvatar({ me, size = 28 }: { me: Me | null | undefined; size?: number }) {
  const [broken, setBroken] = useState(false)
  const initials = (me?.name ?? 'You').split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]!.toUpperCase()).join('') || 'Y'
  return me?.avatar && !broken ? (
    <img src={me.avatar} alt="" onError={() => setBroken(true)} className="shrink-0 rounded-full object-cover ring-1 ring-white/15" style={{ width: size, height: size }} />
  ) : (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#3b4a6b,#24303f)] text-[10px] font-semibold text-white/90 ring-1 ring-white/15" style={{ width: size, height: size }}>{initials}</span>
  )
}

/** Kept for callers that still want the plain mark. */
export function SpydaOrb({ busy = false, size = 'md' }: { busy?: boolean; size?: 'sm' | 'md' }) {
  return <SpydaAvatar busy={busy} size={size === 'sm' ? 24 : 32} />
}

/** The panel header every page's Spyda AI shares. */
export function SpydaAiHeader({ page, subtitle, busy, onClose, actions }: { page: string; subtitle: string; busy?: boolean; onClose: () => void; actions?: ReactNode }) {
  return (
    <div className="relative shrink-0 overflow-hidden border-b border-white/[0.06] bg-[linear-gradient(180deg,rgba(157,250,176,0.06),rgba(157,250,176,0)_80%)] px-4 py-3">
      <div aria-hidden className="pointer-events-none absolute -top-20 left-6 h-36 w-56 rounded-full bg-primary/[0.09] blur-3xl" />
      <div className="relative flex items-center gap-3">
        <SpydaAvatar size={40} busy={busy} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[14px] font-semibold tracking-[-0.01em]">
            Spyda AI
            <span className="rounded-full border border-primary/25 bg-primary/[0.08] px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.12em] text-primary/90">{page}</span>
          </p>
          <p className="truncate text-[10.5px] text-muted-foreground">
            {busy ? <span className="text-primary/90">typing…</span> : <><span className="text-primary/80">Online</span> · {subtitle}</>}
          </p>
        </div>
        {actions}
        <button type="button" onClick={onClose} aria-label="Close Spyda AI" className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>
    </div>
  )
}

/** The frame a page's Spyda AI sits in: a side panel on a computer, a sheet on a phone. */
export const SPYDA_AI_ASIDE = 'spyda-ai-panel mac-sidebar fixed inset-x-0 bottom-0 z-40 flex h-[72dvh] flex-col overflow-hidden rounded-t-2xl border-t border-white/[0.08] bg-[#0d0e10] shadow-[0_-20px_60px_rgba(0,0,0,0.5)] lg:static lg:z-auto lg:h-auto lg:w-[360px] lg:shrink-0 lg:rounded-none lg:border-l lg:border-t-0 lg:shadow-none'

/* ── the chat ────────────────────────────────────────────────────── */

export type AssistResult = {
  summary: string
  /** What applying it changes, one short line each. Empty: nothing to apply. */
  changes: string[]
  /** Files the plan points at (Media "find"), shown as chips. */
  found?: Array<{ id: string; name: string; thumbnail?: string | null }>
  /** Applies the plan; may return a way to undo it. */
  apply?: () => void | (() => void) | Promise<void | (() => void)>
  applyLabel?: string
}

type Turn =
  | { id: number; at: Date; role: 'user'; text: string }
  | { id: number; at: Date; role: 'assistant'; result: AssistResult; state: 'ready' | 'applying' | 'applied' | 'undone'; undo?: () => void }
  | { id: number; at: Date; role: 'error'; text: string }

export type SpydaAiChatProps = {
  page: string
  subtitle: string
  intro: string
  suggestions: Array<{ label: string; request: string }>
  placeholder: string
  credits: number
  /** Why Spyda AI cannot work on this page yet (e.g. nothing on the timeline). */
  blocked?: string | null
  /** The steps shown while Claude works. */
  steps: string[]
  run: (request: string, history: Array<{ role: 'user' | 'assistant'; text: string }>, onStep: (index: number) => void) => Promise<AssistResult>
  onFound?: (id: string) => void
  onClose: () => void
}

let nextTurn = 0
const clock = (at: Date) => at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** One message row: avatar, name and time, then the bubble. */
function Row({ mine, avatar, name, at, children, read }: { mine: boolean; avatar: ReactNode; name: string; at?: Date; children: ReactNode; read?: boolean }) {
  return (
    <div className={`spyda-ai-rise flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
      <div className="mb-[18px] shrink-0">{avatar}</div>
      <div className={`flex min-w-0 max-w-[82%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
        {children}
        <span className={`mt-1 flex items-center gap-1 px-1 text-[9.5px] text-muted-foreground/70 ${mine ? 'flex-row-reverse' : ''}`}>
          <span className="font-medium text-muted-foreground/90">{name}</span>
          {at ? <span>· {clock(at)}</span> : null}
          {mine && read ? <CheckCheck className="h-3 w-3 text-primary/80" /> : null}
        </span>
      </div>
    </div>
  )
}

export default function SpydaAiChat({ page, subtitle, intro, suggestions, placeholder, credits, blocked, steps, run, onFound, onClose }: SpydaAiChatProps) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [working, setWorking] = useState<number | null>(null)
  const me = useMe()
  const signedIn = me !== null
  const firstName = me?.name.split(/\s+/)[0]
  const scroller = useRef<HTMLDivElement | null>(null)
  const input = useRef<HTMLTextAreaElement | null>(null)
  const [opened] = useState(() => new Date())

  // Follow the conversation as it grows.
  useEffect(() => { const box = scroller.current; if (box) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }) }, [turns.length, working])
  // The composer grows with what is typed, up to six lines.
  useLayoutEffect(() => { const box = input.current; if (!box) return; box.style.height = '0px'; box.style.height = `${Math.min(132, box.scrollHeight)}px` }, [draft])

  const send = async (text = draft) => {
    const ask = text.trim()
    if (!ask || working !== null || blocked || !signedIn) return
    const history = turns.flatMap((turn): Array<{ role: 'user' | 'assistant'; text: string }> => (turn.role === 'user' ? [{ role: 'user', text: turn.text }] : turn.role === 'assistant' ? [{ role: 'assistant', text: turn.result.summary }] : []))
    setTurns(current => [...current, { id: nextTurn++, at: new Date(), role: 'user', text: ask }])
    setDraft('')
    setWorking(0)
    try {
      const result = await run(ask, history, index => setWorking(index))
      setTurns(current => [...current, { id: nextTurn++, at: new Date(), role: 'assistant', result, state: 'ready' }])
    } catch (error) {
      setTurns(current => [...current, { id: nextTurn++, at: new Date(), role: 'error', text: error instanceof Error ? error.message : 'Spyda AI could not answer. Nothing was charged.' }])
    } finally {
      setWorking(null)
    }
  }

  const apply = async (id: number) => {
    const turn = turns.find(item => item.id === id)
    if (!turn || turn.role !== 'assistant' || !turn.result.apply) return
    setTurns(current => current.map(item => (item.id === id && item.role === 'assistant' ? { ...item, state: 'applying' } : item)))
    try {
      const undo = await turn.result.apply()
      setTurns(current => current.map(item => (item.id === id && item.role === 'assistant' ? { ...item, state: 'applied', undo: typeof undo === 'function' ? undo : undefined } : item)))
    } catch (error) {
      setTurns(current => [...current.map(item => (item.id === id && item.role === 'assistant' ? { ...item, state: 'ready' as const } : item)), { id: nextTurn++, at: new Date(), role: 'error', text: error instanceof Error ? error.message : 'That could not be applied.' }])
    }
  }
  const undo = (id: number) => setTurns(current => current.map(item => {
    if (item.id !== id || item.role !== 'assistant' || !item.undo) return item
    item.undo()
    return { ...item, state: 'undone', undo: undefined }
  }))

  const ai = <SpydaAvatar size={30} animated={false} />
  const lastAi = turns.reduce((last, turn) => (turn.role === 'user' ? last : turn.id), -1)
  const aiFor = (id: number) => (id === lastAi && working === null ? <SpydaAvatar size={30} /> : ai)
  const you = <MeAvatar me={me} size={28} />
  const youName = 'You'
  // A user message counts as read once Spyda AI has answered after it.
  const answered = (index: number) => turns.slice(index + 1).some(turn => turn.role !== 'user')

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SpydaAiHeader page={page} subtitle={subtitle} busy={working !== null} onClose={onClose} />

      <div ref={scroller} className="spyda-ai-thread relative min-h-0 flex-1 overflow-y-auto px-3.5 py-4" aria-live="polite">
        <div className="mb-4 flex items-center gap-3 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/60">
          <span className="h-px flex-1 bg-white/[0.06]" />Today<span className="h-px flex-1 bg-white/[0.06]" />
        </div>

        <div className="space-y-4">
          {/* Spyda AI says hello first, like any messenger. */}
          <Row mine={false} avatar={turns.length ? ai : <SpydaAvatar size={30} />} name="Spyda AI" at={opened}>
            <div className="spyda-bubble-ai rounded-[18px] rounded-bl-md px-3.5 py-2.5">
              <p className="text-[12.5px] font-semibold leading-5">{firstName ? `Hi ${firstName}! ` : 'Hi! '}{intro}</p>
              <p className="mt-1 text-[11.5px] leading-5 text-foreground/70">
                {blocked ?? 'Tell me in your own words. I’ll show you exactly what I’ll change, and nothing changes until you tap Apply.'}
              </p>
            </div>
          </Row>
          {!turns.length && !blocked && signedIn ? (
            <div className="flex flex-wrap gap-1.5 pl-9">
              {suggestions.map((item, index) => (
                <button key={item.label} type="button" onClick={() => void send(item.request)} disabled={working !== null}
                  style={{ animationDelay: `${120 + index * 45}ms` }}
                  className="spyda-ai-rise rounded-full border border-primary/25 bg-primary/[0.05] px-3 py-1.5 text-[11px] font-medium text-primary/95 transition-[background-color,border-color,transform] duration-150 hover:border-primary/50 hover:bg-primary/[0.12] active:scale-[0.97] disabled:opacity-40">
                  {item.label}
                </button>
              ))}
            </div>
          ) : null}
          {me === null ? (
            <Row mine={false} avatar={ai} name="Spyda AI">
              <div className="spyda-bubble-ai rounded-[18px] rounded-bl-md px-3.5 py-2.5 text-[11.5px] leading-5 text-foreground/75">Sign in and I can start editing with you.</div>
            </Row>
          ) : null}

          {turns.map((turn, index) => turn.role === 'user' ? (
            <Row key={turn.id} mine avatar={you} name={youName} at={turn.at} read={answered(index)}>
              <p className="spyda-bubble-me whitespace-pre-wrap rounded-[18px] rounded-br-md px-3.5 py-2 text-[12.5px] leading-5">{turn.text}</p>
            </Row>
          ) : turn.role === 'error' ? (
            <Row key={turn.id} mine={false} avatar={aiFor(turn.id)} name="Spyda AI" at={turn.at}>
              <p role="alert" className="rounded-[18px] rounded-bl-md border border-red-400/20 bg-red-500/[0.08] px-3.5 py-2.5 text-[11.5px] leading-5 text-red-200">{turn.text}</p>
            </Row>
          ) : (
            <Row key={turn.id} mine={false} avatar={aiFor(turn.id)} name="Spyda AI" at={turn.at}>
              <div className="spyda-bubble-ai w-full min-w-[220px] overflow-hidden rounded-[18px] rounded-bl-md">
                <p className="px-3.5 pb-2.5 pt-2.5 text-[12.5px] leading-5">{turn.result.summary}</p>
                {turn.result.found?.length ? (
                  <div className="flex flex-wrap gap-1.5 px-3 pb-3">
                    {turn.result.found.map(item => (
                      <button key={item.id} type="button" onClick={() => onFound?.(item.id)} className="flex max-w-full items-center gap-1.5 rounded-xl border border-white/[0.08] bg-black/20 py-1 pl-1 pr-2.5 text-[10.5px] transition-colors hover:border-primary/40">
                        {item.thumbnail ? <img src={item.thumbnail} alt="" className="h-7 w-7 rounded-lg object-cover" /> : <span className="h-7 w-7 rounded-lg bg-white/[0.06]" />}
                        <span className="truncate">{item.name}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
                {turn.result.changes.length ? (
                  <div className={`mx-2 mb-2 overflow-hidden rounded-[14px] border transition-colors ${turn.state === 'applied' ? 'border-primary/30 bg-primary/[0.06]' : 'border-white/[0.07] bg-black/25'}`}>
                    <p className="px-3 pt-2.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">{turn.state === 'applied' ? 'Changed' : 'What will change'}</p>
                    <ul className="space-y-1.5 px-3 pb-2.5 pt-1.5">
                      {turn.result.changes.map(line => (
                        <li key={line} className="flex gap-2 text-[11px] leading-[1.45] text-foreground/85">
                          <span className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${turn.state === 'applied' ? 'bg-primary' : 'bg-primary/40'}`} />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                    {turn.result.apply ? (
                      <div className="flex items-center gap-2 border-t border-white/[0.06] p-1.5">
                        {turn.state === 'applied' ? (
                          <>
                            <span className="flex flex-1 items-center gap-1.5 pl-1.5 text-[11px] font-semibold text-primary"><Check className="h-3.5 w-3.5" /> Applied</span>
                            {turn.undo ? <button type="button" onClick={() => undo(turn.id)} className="inline-flex h-7 items-center gap-1 rounded-full px-3 text-[11px] font-semibold text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><Undo2 className="h-3.5 w-3.5" /> Undo</button> : null}
                          </>
                        ) : turn.state === 'undone' ? (
                          <>
                            <span className="flex-1 pl-1.5 text-[11px] text-muted-foreground">Undone</span>
                            <button type="button" onClick={() => void apply(turn.id)} className="h-7 rounded-full px-3 text-[11px] font-semibold text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">Apply again</button>
                          </>
                        ) : (
                          <button type="button" onClick={() => void apply(turn.id)} disabled={turn.state === 'applying'}
                            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full bg-primary text-[12px] font-semibold text-primary-foreground shadow-[0_6px_20px_-8px_rgba(157,250,176,0.7)] transition-transform active:scale-[0.98] disabled:opacity-60">
                            <Check className="h-3.5 w-3.5" /> {turn.state === 'applying' ? 'Applying…' : turn.result.applyLabel ?? 'Apply'}
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </Row>
          ))}

          {working !== null ? (
            <Row mine={false} avatar={<SpydaAvatar size={30} busy />} name="Spyda AI">
              <div className="spyda-bubble-ai rounded-[18px] rounded-bl-md px-3.5 py-2.5">
                <span className="flex items-center gap-1" aria-label="Spyda AI is typing">
                  <span className="spyda-typing-dot" /><span className="spyda-typing-dot" /><span className="spyda-typing-dot" />
                </span>
                <span className="spyda-ai-shimmer mt-1.5 block text-[11px]">{steps[Math.min(working, steps.length - 1)]}</span>
              </div>
            </Row>
          ) : null}
        </div>
      </div>

      <div className="shrink-0 border-t border-white/[0.05] bg-[#0d0e10]/95 px-3 pb-3 pt-2 backdrop-blur">
        {turns.length && !blocked && working === null && suggestions.length ? (
          <div className="no-scrollbar -mx-3 mb-2 flex gap-1.5 overflow-x-auto px-3">
            {suggestions.map(item => (
              <button key={item.label} type="button" onClick={() => void send(item.request)} className="shrink-0 rounded-full border border-white/[0.08] px-2.5 py-1 text-[10px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground">{item.label}</button>
            ))}
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <MeAvatar me={me} size={30} />
          <div className="spyda-ai-composer flex min-w-0 flex-1 items-end rounded-[22px] border border-white/[0.09] bg-white/[0.04] transition-[border-color,box-shadow] focus-within:border-primary/45 focus-within:shadow-[0_0_0_3px_rgba(157,250,176,0.08)]">
            <textarea ref={input} value={draft} rows={1} maxLength={3000} disabled={Boolean(blocked) || !signedIn}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send() } }}
              placeholder={signedIn ? placeholder : 'Sign in to chat with Spyda AI'}
              aria-label={`Message Spyda AI on the ${page} page`}
              className="block max-h-[132px] min-w-0 flex-1 resize-none bg-transparent py-[9px] pl-4 pr-1 text-[12.5px] leading-5 outline-none placeholder:text-muted-foreground/55 disabled:opacity-50" />
            <button type="button" onClick={() => void send()} disabled={!draft.trim() || working !== null || Boolean(blocked) || !signedIn} aria-label="Send to Spyda AI"
              className="m-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_4px_14px_-4px_rgba(157,250,176,0.7)] transition-[opacity,transform,background-color] active:scale-90 disabled:bg-white/[0.08] disabled:text-muted-foreground disabled:shadow-none">
              <ArrowUp className="h-4 w-4" strokeWidth={2.4} />
            </button>
          </div>
        </div>
        <p className="mt-1.5 pl-10 text-[9.5px] text-muted-foreground/65">{credits} credits a message · refunded if it fails · Enter to send</p>
        <BrandMentionMenu draft={draft} setDraft={setDraft} className="mt-1.5" />
      </div>
    </div>
  )
}
