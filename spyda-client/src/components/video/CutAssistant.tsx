import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Loader2, Scissors, Sparkles, X } from '../ui/icons'
import {
  CUT_AI_CREDITS, clipList, findSilences, mixEditSound, normaliseRanges, requestCutPlan, savedSeconds, stillTimes, transcribeEdit,
  type Cut, type CutPlan, type Range, type Word,
} from '../../lib/video/cut-ai'
import { formatTime, layout, type MediaItem, type VideoProject } from '../../lib/video/timeline'
import { supabase } from '../../lib/supabase'

const QUICK = [
  { label: 'Remove pauses and filler words', request: 'Remove the long pauses and the filler words (um, uh, you know). Keep a natural rhythm.' },
  { label: 'Cut repeats and mistakes', request: 'Cut the false starts, repeated lines and mistakes. Keep the best take of each line.' },
  { label: 'Find the best 30 seconds', request: 'Keep only the best 30 seconds: one strong, complete moment that works on its own as a short clip. Cut everything else.' },
  { label: 'Tighten to 60 seconds', request: 'Tighten the edit to about 60 seconds. Keep the main points and complete sentences; cut the rest.' },
]

const KIND_LABEL: Record<Cut['kind'], string> = {
  silence: 'Pause', filler: 'Filler', repeat: 'Repeat', mistake: 'Mistake', 'off-topic': 'Off topic', trim: 'Trim', other: 'Cut',
}

type Step = 'listen' | 'transcribe' | 'look' | 'plan'
const STEPS: Array<{ id: Step; label: string }> = [
  { id: 'listen', label: 'Listening to your edit' },
  { id: 'transcribe', label: 'Writing down every word' },
  { id: 'look', label: 'Looking at the shots' },
  { id: 'plan', label: 'Claude Opus 5.5 is planning the cuts' },
]

type Phase =
  | { step: 'ask' }
  | { step: 'working'; at: Step; progress: number }
  | { step: 'review'; plan: CutPlan; range: Range }
  | { step: 'applied'; count: number; saved: number }

/** Heard once per version of the main track, so a second request does not transcribe again. */
type Heard = { key: string; words: Word[]; silences: Range[] }

/**
 * Spyda AI on the Cut page: say what to cut, Claude Opus 5.5 proposes the
 * cuts (shown on the timeline), you untick any you want to keep and apply
 * them as one ripple cut that Ctrl+Z undoes.
 */
export default function CutAssistant({ project, media, selected, captureStills, onPreview, onApply, onSeek, onClose }: {
  project: VideoProject
  media: MediaItem[]
  /** The selected main-track clip's place on the timeline, to work on just that part. */
  selected: (Range & { name: string }) | null
  captureStills: (times: number[]) => Promise<Array<{ t: number; image: string }>>
  /** The cuts to show on the timeline while you review them (null clears them). */
  onPreview: (cuts: Range[] | null) => void
  onApply: (cuts: Range[], summary: string) => void
  onSeek: (time: number) => void
  onClose: () => void
}) {
  const [request, setRequest] = useState('')
  const [scope, setScope] = useState<'all' | 'clip'>('all')
  const [phase, setPhase] = useState<Phase>({ step: 'ask' })
  const [error, setError] = useState('')
  const [off, setOff] = useState<Set<number>>(new Set())
  const heard = useRef<Heard | null>(null)
  const [signedIn, setSignedIn] = useState(true)
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session))) }, [])
  const total = layout(project.clips).total
  // The main track's sound changes only when its clips do.
  const soundKey = useMemo(() => JSON.stringify(project.clips.map(clip => [clip.mediaId, clip.in, clip.out, clip.speed, clip.muted, clip.volume])), [project.clips])

  useEffect(() => { if (scope === 'clip' && !selected) setScope('all') }, [scope, selected])
  // The proposed cuts stay on the timeline while you review them.
  const kept = phase.step === 'review' ? phase.plan.cuts.filter((_, index) => !off.has(index)) : null
  useEffect(() => { onPreview(kept) }, [JSON.stringify(kept)]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onPreview(null), []) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async () => {
    const ask = request.trim()
    if (!ask || !total) return
    setError('')
    const range = scope === 'clip' && selected ? { start: selected.start, end: selected.end } : { start: 0, end: total }
    try {
      let sound = heard.current?.key === soundKey ? heard.current : null
      if (!sound) {
        setPhase({ step: 'working', at: 'listen', progress: 0 })
        const samples = await mixEditSound(project, media, share => setPhase({ step: 'working', at: 'listen', progress: share }))
        const silences = findSilences(samples)
        setPhase({ step: 'working', at: 'transcribe', progress: 0 })
        const words = await transcribeEdit(samples, silences, share => setPhase({ step: 'working', at: 'transcribe', progress: share }))
        sound = { key: soundKey, words, silences }
        heard.current = sound
      }
      setPhase({ step: 'working', at: 'look', progress: 0 })
      const frames = await captureStills(stillTimes(range))
      setPhase({ step: 'working', at: 'plan', progress: 0 })
      const plan = await requestCutPlan({ request: ask, duration: total, range, words: sound.words, silences: sound.silences, clips: clipList(project, media), frames })
      if (plan.billing) window.dispatchEvent(new CustomEvent('spyda:wallet', { detail: { balance: plan.billing.walletBalance } }))
      setOff(new Set())
      setPhase({ step: 'review', plan: { summary: plan.summary, cuts: plan.cuts }, range })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Spyda AI could not plan the cuts.')
      setPhase({ step: 'ask' })
    }
  }

  const apply = () => {
    if (phase.step !== 'review' || !kept?.length) return
    const saved = savedSeconds(kept, total)
    onApply(normaliseRanges(kept, total), phase.plan.summary)
    setPhase({ step: 'applied', count: kept.length, saved })
  }

  const working = phase.step === 'working'
  const stepIndex = working ? STEPS.findIndex(item => item.id === phase.at) : -1

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/15 text-primary"><Sparkles className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold">Spyda AI · Cut</p>
          <p className="text-[10px] text-muted-foreground">Claude Opus 5.5 plans the cuts; you approve them</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close Spyda AI" className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {!project.clips.length ? (
          <p className="text-[11px] leading-5 text-muted-foreground">Put a clip on the timeline first. Spyda AI cuts what is on the main track.</p>
        ) : phase.step === 'ask' || working ? (
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Work on</p>
              <div role="radiogroup" aria-label="Part of the edit" className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1">
                {([['all', `Whole edit · ${formatTime(total)}`], ['clip', selected ? `Selected clip · ${formatTime(selected.end - selected.start)}` : 'Selected clip']] as const).map(([id, label]) => (
                  <button key={id} type="button" role="radio" aria-checked={scope === id} disabled={working || (id === 'clip' && !selected)} onClick={() => setScope(id)} title={id === 'clip' && !selected ? 'Select a clip on the main track first' : undefined}
                    className={`h-8 truncate rounded-lg px-2 text-[11px] font-semibold transition-colors disabled:opacity-40 ${scope === id ? 'bg-primary/[0.15] text-primary ring-1 ring-inset ring-primary/40' : 'text-muted-foreground hover:bg-white/[0.06] hover:text-foreground'}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK.map(item => (
                <button key={item.label} type="button" disabled={working} onClick={() => setRequest(item.request)} aria-pressed={request === item.request}
                  className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-colors disabled:opacity-40 ${request === item.request ? 'border-primary/50 bg-primary/[0.12] text-primary' : 'border-white/[0.1] text-muted-foreground hover:border-white/25 hover:text-foreground'}`}>
                  {item.label}
                </button>
              ))}
            </div>

            <label className="block">
              <span className="sr-only">What should Spyda AI cut?</span>
              <textarea value={request} disabled={working} onChange={event => setRequest(event.target.value)} rows={4} maxLength={2000}
                onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void run() }}
                placeholder="Tell Spyda AI what to cut, e.g. “Remove the pauses and every ‘um’, and cut the part where I repeat the intro.”"
                className="w-full resize-none rounded-xl border border-white/[0.08] bg-black/30 p-3 text-[12px] leading-5 outline-none placeholder:text-muted-foreground/70 focus:border-primary/50" />
            </label>

            {error ? <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-[11px] leading-5 text-red-300">{error}</p> : null}

            {working ? (
              <ol className="space-y-2 rounded-xl bg-white/[0.03] p-3" aria-live="polite">
                {STEPS.map((item, index) => (
                  <li key={item.id} className={`flex items-center gap-2 text-[11px] ${index > stepIndex ? 'text-muted-foreground/60' : ''}`}>
                    {index < stepIndex ? <Check className="h-3.5 w-3.5 text-primary" /> : index === stepIndex ? <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> : <span className="h-3.5 w-3.5 rounded-full border border-white/20" />}
                    <span className="flex-1">{item.label}</span>
                    {index === stepIndex && phase.progress > 0 && phase.progress < 1 ? <span className="font-mono text-[10px] text-muted-foreground">{Math.round(phase.progress * 100)}%</span> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <button type="button" onClick={() => void run()} disabled={!request.trim() || !signedIn}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary text-[12px] font-semibold text-primary-foreground transition-opacity disabled:opacity-40">
                <Sparkles className="h-4 w-4" /> Plan the cuts · {CUT_AI_CREDITS} credits
              </button>
            )}
            <p className="text-[10px] leading-4 text-muted-foreground">
              {signedIn ? 'Nothing changes until you apply the cuts. Credits are taken only when the plan is ready; if it fails, nothing is charged.' : 'Sign in to use Spyda AI.'}
            </p>
          </div>
        ) : phase.step === 'review' ? (
          <div className="space-y-3">
            <p className="rounded-xl bg-white/[0.03] p-3 text-[12px] leading-5">{phase.plan.summary}</p>
            {phase.plan.cuts.length ? (
              <>
                <p className="text-[11px] text-muted-foreground">
                  <b className="text-foreground">{kept!.length} of {phase.plan.cuts.length} cuts</b> · saves {formatTime(savedSeconds(kept!, total))} · untick any you want to keep
                </p>
                <ul className="space-y-1">
                  {phase.plan.cuts.map((cut, index) => {
                    const on = !off.has(index)
                    return (
                      <li key={`${cut.start}-${cut.end}`} className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors ${on ? 'border-red-400/25 bg-red-500/[0.06]' : 'border-white/[0.06] opacity-60'}`}>
                        <input type="checkbox" checked={on} aria-label={`Cut ${formatTime(cut.start)} to ${formatTime(cut.end)}`} onChange={() => setOff(current => { const next = new Set(current); if (next.has(index)) next.delete(index); else next.add(index); return next })} className="h-3.5 w-3.5 accent-[#9dfab0]" />
                        <button type="button" onClick={() => onSeek(Math.max(0, cut.start - 1))} title="Go there on the timeline" className="min-w-0 flex-1 text-left">
                          <span className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] text-foreground/90">{formatTime(cut.start)}–{formatTime(cut.end)}</span>
                            <span className="rounded bg-white/[0.06] px-1 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">{KIND_LABEL[cut.kind]}</span>
                          </span>
                          <span className="block truncate text-[10px] text-muted-foreground">{cut.reason}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </>
            ) : null}
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setPhase({ step: 'ask' })} className="h-9 flex-1 rounded-lg bg-white/[0.06] text-[12px] font-semibold hover:bg-white/[0.1]">{phase.plan.cuts.length ? 'Discard' : 'Back'}</button>
              {phase.plan.cuts.length ? (
                <button type="button" onClick={apply} disabled={!kept!.length} className="inline-flex h-9 flex-[2] items-center justify-center gap-1.5 rounded-lg bg-primary text-[12px] font-semibold text-primary-foreground disabled:opacity-40">
                  <Scissors className="h-3.5 w-3.5" /> Apply {kept!.length} cut{kept!.length === 1 ? '' : 's'}
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-[13px] font-semibold"><Check className="h-4 w-4 text-primary" /> {phase.count} cut{phase.count === 1 ? '' : 's'} applied</p>
            <p className="text-[11px] leading-5 text-muted-foreground">The edit is {formatTime(phase.saved)} shorter. Press <b className="text-foreground">Ctrl+Z</b> to undo all of it.</p>
            <button type="button" onClick={() => { setRequest(''); setPhase({ step: 'ask' }) }} className="h-9 w-full rounded-lg bg-white/[0.06] text-[12px] font-semibold hover:bg-white/[0.1]">Ask for more cuts</button>
          </div>
        )}
      </div>
    </div>
  )
}
