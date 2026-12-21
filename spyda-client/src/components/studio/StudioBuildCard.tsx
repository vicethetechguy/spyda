import { useState } from 'react'
import { Check, Loader2, Sparkles, Square } from '../ui/icons'
import { BUILD_LEVELS, BUILD_PAGE_CHOICES, MAX_BUILD_PAGES, buildPrice, clampPages, pagesMentioned, type BuildLevel } from '../../lib/studio/build'

/**
 * Asked before Spyda AI builds a whole ebook or deck: how many pages, how
 * smart, and the price, confirmed before anything is charged. While it builds,
 * the same card shows the progress and can stop it.
 */

export type BuildProgress =
  | { stage: 'setup' }
  /** Spyda had nothing to go on and asked about the subject; the answer comes in the chat. */
  | { stage: 'question'; pages: number; level: BuildLevel; replace: boolean }
  | { stage: 'outline' }
  | { stage: 'writing'; done: number; to: number; total: number; spent: number }
  | { stage: 'finished'; done: number; total: number; spent: number; stopped?: string }

type Props = {
  topic: string
  kind: 'ebook' | 'presentation'
  progress: BuildProgress
  /** Pages already in the document (0 for a blank starter): the build can replace them. */
  existing: number
  onStart: (pages: number, level: BuildLevel, replace: boolean) => void
  onCancel: () => void
  onStop: () => void
}

export default function StudioBuildCard({ topic, kind, progress, existing, onStart, onCancel, onStop }: Props) {
  const noun = kind === 'ebook' ? 'pages' : 'slides'
  const mentioned = pagesMentioned(topic)
  const [pages, setPages] = useState(mentioned && (BUILD_PAGE_CHOICES as readonly number[]).includes(mentioned) ? mentioned : kind === 'ebook' ? 20 : 10)
  const [custom, setCustom] = useState(mentioned && !(BUILD_PAGE_CHOICES as readonly number[]).includes(mentioned) ? String(mentioned) : '')
  const [level, setLevel] = useState<BuildLevel>('advanced')
  const [replace, setReplace] = useState(true)
  const count = custom ? clampPages(Number(custom)) : pages
  const price = buildPrice(count, level)

  if (progress.stage === 'question') {
    return (
      <div className="spyda-ai-rise rounded-2xl border border-amber-300/20 bg-amber-300/[0.05] p-3.5" role="status">
        <p className="flex items-center gap-2 text-[13px] font-semibold"><Sparkles className="h-4 w-4 text-amber-200" /> I need a little more first</p>
        <p className="mt-1 text-[11px] leading-4 text-muted-foreground">Answer in the chat and I will plan the {progress.pages} {noun} with your details. Nothing has been charged.</p>
        <button type="button" onClick={onCancel} className="mt-2.5 h-7 rounded-full border border-white/[0.1] px-3 text-[11px] text-muted-foreground transition-colors hover:text-foreground">Cancel</button>
      </div>
    )
  }

  if (progress.stage !== 'setup') {
    const total = progress.stage === 'writing' || progress.stage === 'finished' ? progress.total : 0
    const done = progress.stage === 'writing' || progress.stage === 'finished' ? progress.done : 0
    const share = total ? Math.round((done / total) * 100) : 4
    return (
      <div className="spyda-ai-rise rounded-2xl border border-primary/20 bg-primary/[0.06] p-3.5" role="status" aria-live="polite">
        <p className="flex items-center gap-2 text-[13px] font-semibold">
          {progress.stage === 'finished' ? <Check className="h-4 w-4 text-primary" /> : <Loader2 className="h-4 w-4 animate-spin text-primary" />}
          {progress.stage === 'outline' ? `Planning your ${noun}…`
            : progress.stage === 'writing' ? `Writing ${noun} ${Math.min(done + 1, total)}–${progress.to} of ${total}`
              : progress.stopped ? `Stopped at ${done} of ${total} ${noun}` : `All ${total} ${noun} written`}
        </p>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${progress.stage === 'finished' && !progress.stopped ? 100 : share}%` }} />
        </div>
        <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
          {progress.stage === 'outline' ? 'Planning is free. Each batch is charged only when it is written.'
            : progress.stage === 'finished' && progress.stopped ? `${progress.stopped} You paid ${progress.spent.toLocaleString()} credits, only for the ${noun} written.`
              : `${progress.spent.toLocaleString()} credits so far.`}
        </p>
        {progress.stage === 'writing' || progress.stage === 'outline' ? (
          <button type="button" onClick={onStop} className="mt-2.5 inline-flex h-7 items-center gap-1.5 rounded-full border border-white/[0.1] px-3 text-[11px] text-muted-foreground transition-colors hover:text-foreground">
            <Square className="h-2.5 w-2.5 fill-current" /> Stop after this batch
          </button>
        ) : null}
      </div>
    )
  }

  return (
    <div className="spyda-ai-rise rounded-2xl border border-white/[0.08] bg-white/[0.035] p-3.5">
      <p className="flex items-center gap-2 text-[13px] font-semibold"><Sparkles className="h-4 w-4 text-primary" /> Before I build it</p>
      <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-muted-foreground">“{topic}”</p>

      <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">How many {noun}?</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label={`How many ${noun}`}>
        {BUILD_PAGE_CHOICES.map(choice => (
          <button key={choice} type="button" role="radio" aria-checked={!custom && pages === choice} onClick={() => { setPages(choice); setCustom('') }}
            className={`h-8 min-w-[44px] rounded-full px-3 text-[12px] font-semibold transition-colors ${!custom && pages === choice ? 'bg-primary text-primary-foreground' : 'bg-white/[0.06] text-foreground/80 hover:bg-white/[0.1]'}`}>
            {choice}
          </button>
        ))}
        <input value={custom} onChange={event => setCustom(event.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" placeholder="Other"
          aria-label={`Another number of ${noun}, up to ${MAX_BUILD_PAGES}`}
          className={`h-8 w-[70px] rounded-full bg-white/[0.06] px-3 text-center text-[12px] outline-none placeholder:text-muted-foreground/60 ${custom ? 'ring-1 ring-primary' : ''}`} />
      </div>

      <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">How smart?</p>
      <div className="mt-1.5 space-y-1.5" role="radiogroup" aria-label="How smart">
        {BUILD_LEVELS.map(item => (
          <button key={item.id} type="button" role="radio" aria-checked={level === item.id} onClick={() => setLevel(item.id)}
            className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${level === item.id ? 'border-primary/60 bg-primary/[0.08]' : 'border-white/[0.07] hover:bg-white/[0.04]'}`}>
            <span className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${level === item.id ? 'border-primary' : 'border-white/30'}`}>
              {level === item.id ? <span className="h-1.5 w-1.5 rounded-full bg-primary" /> : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2 text-[12px] font-semibold">{item.label}<span className="text-[11px] font-medium text-muted-foreground">{item.credits} / {noun === 'pages' ? 'page' : 'slide'}</span></span>
              <span className="block text-[10.5px] leading-4 text-muted-foreground">{item.model} · {item.note}</span>
            </span>
          </button>
        ))}
      </div>

      {existing ? (
        <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/[0.07] px-3 py-2">
          <input type="checkbox" checked={replace} onChange={event => setReplace(event.target.checked)} className="mt-0.5 h-3.5 w-3.5 accent-[hsl(var(--primary))]" />
          <span className="text-[11px] leading-4">
            <span className="block font-semibold">Replace the {existing} current {existing === 1 ? noun.slice(0, -1) : noun}</span>
            <span className="text-muted-foreground">Their text is not reused. Undo brings them back. Untick to add the new {noun} after them.</span>
          </span>
        </label>
      ) : null}

      <div className="mt-3 flex items-center justify-between rounded-xl bg-black/30 px-3 py-2">
        <span className="text-[11px] text-muted-foreground">{count} {noun} · {BUILD_LEVELS.find(item => item.id === level)?.label}</span>
        <span className="text-[13px] font-semibold">{price.toLocaleString()} credits</span>
      </div>
      <p className="mt-1.5 text-[10.5px] leading-4 text-muted-foreground">Charged a few {noun} at a time as they are written. Anything that fails is refunded, and stopping early costs only what was written.</p>

      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => onStart(count, level, Boolean(existing) && replace)} className="h-9 flex-1 rounded-full bg-primary text-[12px] font-semibold text-primary-foreground transition-transform active:scale-[0.98]">
          Build {count} {noun}
        </button>
        <button type="button" onClick={onCancel} className="h-9 rounded-full border border-white/[0.1] px-3.5 text-[12px] text-muted-foreground transition-colors hover:text-foreground">
          Just edit
        </button>
      </div>
    </div>
  )
}
