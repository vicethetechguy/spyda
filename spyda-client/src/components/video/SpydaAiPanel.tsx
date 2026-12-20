import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import BrandMentionMenu from '../brand/BrandMentionMenu'
import { ArrowUp, Check, Undo2, X } from '../ui/icons'
import { supabase } from '../../lib/supabase'

/**
 * Spyda AI's look, shared by every page of the video studio: the header with
 * its orb, the conversation, plan cards with Apply / Undo, the thinking
 * state and the composer. Cut and Edit use the header and frame; the other
 * pages use the whole chat (SpydaAiChat).
 */

export function SpydaOrb({ busy = false, size = 'md' }: { busy?: boolean; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'h-6 w-6' : 'h-8 w-8'
  return (
    <span aria-hidden className={`spyda-orb relative inline-flex ${box} shrink-0 items-center justify-center rounded-full ${busy ? 'spyda-orb--busy' : ''}`}>
      <span className="absolute inset-0 rounded-full bg-[conic-gradient(from_140deg,#9dfab0,#5ee0ff,#b9a4ff,#9dfab0)] opacity-90" />
      <span className="absolute inset-[2px] rounded-full bg-[#0f1012]" />
      <span className="absolute inset-[5px] rounded-full bg-[radial-gradient(circle_at_35%_30%,#d9ffe2,#9dfab0_45%,#2f7d4a_100%)] shadow-[0_0_14px_rgba(157,250,176,0.55)]" />
    </span>
  )
}

/** The panel header every page's Spyda AI shares. */
export function SpydaAiHeader({ page, subtitle, busy, onClose, actions }: { page: string; subtitle: string; busy?: boolean; onClose: () => void; actions?: ReactNode }) {
  return (
    <div className="relative shrink-0 overflow-hidden border-b border-white/[0.06] px-4 pb-3 pt-3.5">
      <div aria-hidden className="pointer-events-none absolute -top-16 left-1/2 h-32 w-64 -translate-x-1/2 rounded-full bg-primary/[0.10] blur-3xl" />
      <div className="relative flex items-center gap-2.5">
        <SpydaOrb busy={busy} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold tracking-[-0.01em]">
            Spyda AI
            <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{page}</span>
          </p>
          <p className="truncate text-[10px] text-muted-foreground">{subtitle}</p>
        </div>
        {actions}
        <button type="button" onClick={onClose} aria-label="Close Spyda AI" className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>
    </div>
  )
}

/** The frame a page's Spyda AI sits in: a side panel on a computer, a sheet on a phone. */
export const SPYDA_AI_ASIDE = 'spyda-ai-panel mac-sidebar fixed inset-x-0 bottom-0 z-40 flex h-[72dvh] flex-col overflow-hidden rounded-t-2xl border-t border-white/[0.08] bg-[#0f1012] shadow-[0_-20px_60px_rgba(0,0,0,0.5)] lg:static lg:z-auto lg:h-auto lg:w-[340px] lg:shrink-0 lg:rounded-none lg:border-l lg:border-t-0 lg:shadow-none'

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
  | { id: number; role: 'user'; text: string }
  | { id: number; role: 'assistant'; result: AssistResult; state: 'ready' | 'applying' | 'applied' | 'undone'; undo?: () => void }
  | { id: number; role: 'error'; text: string }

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

export default function SpydaAiChat({ page, subtitle, intro, suggestions, placeholder, credits, blocked, steps, run, onFound, onClose }: SpydaAiChatProps) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [working, setWorking] = useState<number | null>(null)
  const [signedIn, setSignedIn] = useState(true)
  const scroller = useRef<HTMLDivElement | null>(null)
  const input = useRef<HTMLTextAreaElement | null>(null)
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session))) }, [])

  // Follow the conversation as it grows.
  useEffect(() => { const box = scroller.current; if (box) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }) }, [turns.length, working])
  // The composer grows with what is typed, up to six lines.
  useLayoutEffect(() => { const box = input.current; if (!box) return; box.style.height = '0px'; box.style.height = `${Math.min(132, box.scrollHeight)}px` }, [draft])

  const send = async (text = draft) => {
    const ask = text.trim()
    if (!ask || working !== null || blocked || !signedIn) return
    const history = turns.flatMap((turn): Array<{ role: 'user' | 'assistant'; text: string }> => (turn.role === 'user' ? [{ role: 'user', text: turn.text }] : turn.role === 'assistant' ? [{ role: 'assistant', text: turn.result.summary }] : []))
    setTurns(current => [...current, { id: nextTurn++, role: 'user', text: ask }])
    setDraft('')
    setWorking(0)
    try {
      const result = await run(ask, history, index => setWorking(index))
      setTurns(current => [...current, { id: nextTurn++, role: 'assistant', result, state: 'ready' }])
    } catch (error) {
      setTurns(current => [...current, { id: nextTurn++, role: 'error', text: error instanceof Error ? error.message : 'Spyda AI could not answer. Nothing was charged.' }])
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
      setTurns(current => [...current.map(item => (item.id === id && item.role === 'assistant' ? { ...item, state: 'ready' as const } : item)), { id: nextTurn++, role: 'error', text: error instanceof Error ? error.message : 'That could not be applied.' }])
    }
  }
  const undo = (id: number) => setTurns(current => current.map(item => {
    if (item.id !== id || item.role !== 'assistant' || !item.undo) return item
    item.undo()
    return { ...item, state: 'undone', undo: undefined }
  }))

  const empty = !turns.length && working === null

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SpydaAiHeader page={page} subtitle={subtitle} busy={working !== null} onClose={onClose} />

      <div ref={scroller} className="spyda-ai-thread min-h-0 flex-1 overflow-y-auto px-4 py-4" aria-live="polite">
        {empty ? (
          <div className="spyda-ai-rise">
            <p className="text-[15px] font-semibold leading-snug tracking-[-0.015em]">{intro}</p>
            <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">Say it in your own words. Spyda AI shows you exactly what it will change, and nothing changes until you apply it.</p>
            {blocked ? (
              <p className="mt-4 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3 text-[11px] leading-5 text-muted-foreground">{blocked}</p>
            ) : (
              <div className="mt-4 grid gap-1.5">
                {suggestions.map((item, index) => (
                  <button key={item.label} type="button" onClick={() => void send(item.request)} disabled={!signedIn}
                    style={{ animationDelay: `${60 + index * 40}ms` }}
                    className="spyda-ai-rise group flex items-center gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 text-left text-[12px] transition-[background-color,border-color,transform] duration-150 hover:border-primary/35 hover:bg-primary/[0.06] active:scale-[0.99] disabled:opacity-40">
                    <span className="flex-1">{item.label}</span>
                    <ArrowUp className="h-3.5 w-3.5 rotate-45 text-muted-foreground transition-colors group-hover:text-primary" />
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {turns.map(turn => turn.role === 'user' ? (
              <div key={turn.id} className="spyda-ai-rise flex justify-end">
                <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-white/[0.08] px-3.5 py-2 text-[12px] leading-5">{turn.text}</p>
              </div>
            ) : turn.role === 'error' ? (
              <p key={turn.id} role="alert" className="spyda-ai-rise rounded-xl border border-red-400/20 bg-red-500/[0.07] px-3 py-2.5 text-[11px] leading-5 text-red-200">{turn.text}</p>
            ) : (
              <div key={turn.id} className="spyda-ai-rise flex gap-2.5">
                <SpydaOrb size="sm" />
                <div className="min-w-0 flex-1 space-y-2.5">
                  <p className="text-[12px] leading-5 text-foreground/95">{turn.result.summary}</p>
                  {turn.result.found?.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {turn.result.found.map(item => (
                        <button key={item.id} type="button" onClick={() => onFound?.(item.id)} className="flex max-w-full items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] py-1 pl-1 pr-2 text-[10px] hover:border-primary/40">
                          {item.thumbnail ? <img src={item.thumbnail} alt="" className="h-6 w-6 rounded object-cover" /> : <span className="h-6 w-6 rounded bg-white/[0.06]" />}
                          <span className="truncate">{item.name}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {turn.result.changes.length ? (
                    <div className={`overflow-hidden rounded-xl border transition-colors ${turn.state === 'applied' ? 'border-primary/30 bg-primary/[0.05]' : 'border-white/[0.08] bg-white/[0.025]'}`}>
                      <ul className="space-y-1.5 px-3 py-2.5">
                        {turn.result.changes.map(line => (
                          <li key={line} className="flex gap-2 text-[11px] leading-[1.45] text-foreground/85">
                            <span className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${turn.state === 'applied' ? 'bg-primary' : 'bg-white/30'}`} />
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                      {turn.result.apply ? (
                        <div className="flex items-center gap-2 border-t border-white/[0.06] px-2 py-2">
                          {turn.state === 'applied' ? (
                            <>
                              <span className="flex flex-1 items-center gap-1.5 pl-1 text-[11px] font-semibold text-primary"><Check className="h-3.5 w-3.5" /> Applied</span>
                              {turn.undo ? <button type="button" onClick={() => undo(turn.id)} className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><Undo2 className="h-3.5 w-3.5" /> Undo</button> : null}
                            </>
                          ) : turn.state === 'undone' ? (
                            <>
                              <span className="flex-1 pl-1 text-[11px] text-muted-foreground">Undone</span>
                              <button type="button" onClick={() => void apply(turn.id)} className="h-7 rounded-lg px-2.5 text-[11px] font-semibold text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">Apply again</button>
                            </>
                          ) : (
                            <button type="button" onClick={() => void apply(turn.id)} disabled={turn.state === 'applying'}
                              className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary text-[12px] font-semibold text-primary-foreground shadow-[0_6px_20px_-8px_rgba(157,250,176,0.6)] transition-transform active:scale-[0.98] disabled:opacity-60">
                              <Check className="h-3.5 w-3.5" /> {turn.state === 'applying' ? 'Applying…' : turn.result.applyLabel ?? 'Apply'}
                            </button>
                          )}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {working !== null ? (
              <div className="spyda-ai-rise flex gap-2.5">
                <SpydaOrb size="sm" busy />
                <ol className="min-w-0 flex-1 space-y-1.5 pt-0.5">
                  {steps.map((step, index) => (
                    <li key={step} className={`flex items-center gap-2 text-[11px] transition-colors ${index < working ? 'text-muted-foreground' : index === working ? '' : 'text-muted-foreground/40'}`}>
                      {index < working ? <Check className="h-3 w-3 text-primary" /> : <span className={`h-1.5 w-1.5 rounded-full ${index === working ? 'animate-pulse bg-primary' : 'bg-white/20'} mx-[3px]`} />}
                      <span className={index === working ? 'spyda-ai-shimmer' : ''}>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        )}
      </div>

      <div className="shrink-0 px-3 pb-3 pt-1">
        {!empty && !blocked && working === null && suggestions.length ? (
          <div className="no-scrollbar -mx-3 mb-2 flex gap-1.5 overflow-x-auto px-3">
            {suggestions.map(item => (
              <button key={item.label} type="button" onClick={() => void send(item.request)} className="shrink-0 rounded-full border border-white/[0.08] px-2.5 py-1 text-[10px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground">{item.label}</button>
            ))}
          </div>
        ) : null}
        <div className="spyda-ai-composer rounded-2xl border border-white/[0.09] bg-white/[0.035] transition-[border-color,box-shadow] focus-within:border-primary/45 focus-within:shadow-[0_0_0_3px_rgba(157,250,176,0.08)]">
          <textarea ref={input} value={draft} rows={1} maxLength={3000} disabled={Boolean(blocked) || !signedIn}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send() } }}
            placeholder={signedIn ? placeholder : 'Sign in to use Spyda AI'}
            aria-label={`Ask Spyda AI on the ${page} page`}
            className="block max-h-[132px] w-full resize-none bg-transparent px-3.5 pt-3 text-[12px] leading-5 outline-none placeholder:text-muted-foreground/60 disabled:opacity-50" />
          <div className="flex items-center gap-2 px-2 pb-2 pt-1">
            <span className="flex-1 pl-1.5 text-[10px] text-muted-foreground/80">{credits} credits a request · refunded if it fails</span>
            <button type="button" onClick={() => void send()} disabled={!draft.trim() || working !== null || Boolean(blocked) || !signedIn} aria-label="Send to Spyda AI"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground transition-[opacity,transform] active:scale-95 disabled:bg-white/[0.08] disabled:text-muted-foreground">
              <ArrowUp className="h-4 w-4" strokeWidth={2.4} />
            </button>
          </div>
        </div>
        <BrandMentionMenu draft={draft} setDraft={setDraft} className="mt-1.5" />
      </div>
    </div>
  )
}
