import { useEffect, useState } from 'react'
import { Check, Loader2, Sparkles, Square } from '../ui/icons'
import { BUILD_LEVELS, BUILD_PAGE_CHOICES, MAX_BUILD_PAGES, buildPrice, builderName, clampPages, engineFor, pagePrice, pagesMentioned, type BuildEngine, type BuildLevel } from '../../lib/studio/build'
import type { Build, BuildPlan } from '../../lib/studio/session'
import { useAiModel, type AiMaker, type AiModelId } from '../../lib/ai-models'
import { claudeKeyHeaders } from '../../lib/spyda-api'
import { ModelMarks } from '../assist/ModelMark'
import { creditLabel, isFreePeriod } from '../../lib/free-period'

/**
 * Asked before Spyda AI builds a whole ebook or deck: who builds it (GPT,
 * Claude or both), how many pages, how smart, and the price, confirmed before
 * anything is charged. While it builds, the same card shows the progress and
 * can stop it; a build that stopped part way can continue from there.
 */

const ENGINES: Array<{ id: BuildEngine; model: AiModelId; label: string; makers: AiMaker[]; how: string }> = [
  { id: 'gpt', model: 'openai-astra', label: 'GPT', makers: ['openai'], how: 'GPT plans, writes and designs it.' },
  { id: 'claude', model: 'claude', label: 'Claude', makers: ['claude'], how: 'Claude plans, writes and designs it.' },
  { id: 'duo', model: 'duo', label: 'Together', makers: ['openai', 'claude'], how: 'GPT plans it, Claude writes and designs it, then GPT checks and fixes every page.' },
]

type Props = {
  build: Build
  kind: 'ebook' | 'presentation'
  /** Pages already in the document (0 for a blank starter): the build can replace them. */
  existing: number
  onStart: (plan: BuildPlan) => void
  onContinue: () => void
  onCancel: () => void
  onStop: () => void
}

export default function StudioBuildCard({ build, kind, existing, onStart, onContinue, onCancel, onStop }: Props) {
  const { topic, progress, plan } = build
  const [model, pickModel] = useAiModel('tools')
  const engine = engineFor(model)
  const [ownKey, setOwnKey] = useState(false)
  useEffect(() => { void claudeKeyHeaders().then(headers => setOwnKey(Object.keys(headers).length > 0)) }, [])
  const noun = kind === 'ebook' ? 'pages' : 'slides'
  const mentioned = pagesMentioned(topic)
  const [pages, setPages] = useState(mentioned && (BUILD_PAGE_CHOICES as readonly number[]).includes(mentioned) ? mentioned : kind === 'ebook' ? 20 : 10)
  const [custom, setCustom] = useState(mentioned && !(BUILD_PAGE_CHOICES as readonly number[]).includes(mentioned) ? String(mentioned) : '')
  const [level, setLevel] = useState<BuildLevel>(plan?.level ?? (model === 'openai' ? 'standard' : 'advanced'))
  const [replace, setReplace] = useState(true)
  const count = custom ? clampPages(Number(custom)) : pages
  const price = buildPrice(count, level, engine, ownKey)
  const perPage = (id: BuildLevel) => (ownKey && engine === 'claude' ? 'Your key' : `${ownKey && engine === 'duo' ? pagePrice(id, 'duo') - pagePrice(id, 'claude') : pagePrice(id, engine)} / ${noun === 'pages' ? 'page' : 'slide'}`)
  const writers = plan ? ENGINES.find(item => item.id === plan.engine)! : null

  if (progress.stage === 'question') {
    return (
      <div className="spyda-ai-rise rounded-2xl border border-amber-300/20 bg-amber-300/[0.05] p-3.5" role="status">
        <p className="flex items-center gap-2 text-[13px] font-semibold"><Sparkles className="h-4 w-4 text-amber-200" /> I need a little more first</p>
        <p className="mt-1 text-[11px] leading-4 text-muted-foreground">Answer in the chat and I will plan the {progress.pages} {noun} with your details. Nothing has been charged.</p>
        <button type="button" onClick={onCancel} className="spyda-glass mt-2.5 h-7 rounded-full px-3 text-[11px] text-muted-foreground transition-colors hover:text-foreground">Cancel</button>
      </div>
    )
  }

  if (progress.stage !== 'setup') {
    const total = progress.stage === 'writing' || progress.stage === 'finished' ? progress.total : 0
    const done = progress.stage === 'writing' || progress.stage === 'finished' ? progress.done : 0
    const remaining = progress.stage === 'finished' && progress.stopped && build.outline ? total - done : 0
    const share = total ? Math.round((done / total) * 100) : 4
    return (
      <div className="spyda-ai-rise rounded-2xl border border-primary/20 bg-primary/[0.06] p-3.5" role="status" aria-live="polite">
        <p className="flex items-center gap-2 text-[13px] font-semibold">
          {progress.stage === 'finished' ? <Check className="h-4 w-4 text-primary" /> : <Loader2 className="h-4 w-4 animate-spin text-primary" />}
          <span className="min-w-0 flex-1">{progress.stage === 'outline' ? `Planning your ${noun}…`
            : progress.stage === 'writing' ? `Writing ${noun} ${Math.min(done + 1, total)}–${progress.to} of ${total}`
              : progress.stopped ? `Stopped at ${done} of ${total} ${noun}` : `All ${total} ${noun} written`}</span>
          {writers ? <ModelMarks makers={writers.makers} size={22} /> : null}
        </p>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${progress.stage === 'finished' && !progress.stopped ? 100 : share}%` }} />
        </div>
        <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
          {progress.stage === 'outline' ? `${isFreePeriod() ? '' : 'Planning is free. Each batch is charged only when it is written. '}You can leave this page; it keeps going while Spyda is open.`
            : progress.stage === 'finished' && progress.stopped ? `${progress.stopped}${isFreePeriod() ? '' : ` The ${noun} here cost ${progress.spent.toLocaleString()} credits.`}`
              : progress.stage === 'writing' ? `${isFreePeriod() ? 'Free until January 31.' : `${progress.spent.toLocaleString()} credits so far.`} Every batch is saved as it lands, and you can leave this page while it works.`
                : isFreePeriod() ? 'No credits used.' : `${progress.spent.toLocaleString()} credits.`}
        </p>
        {progress.stage === 'writing' || progress.stage === 'outline' ? (
          <button type="button" onClick={onStop} className="spyda-glass mt-2.5 inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] text-muted-foreground transition-colors hover:text-foreground">
            <Square className="h-2.5 w-2.5 fill-current" /> Stop after this batch
          </button>
        ) : null}
        {remaining && plan ? (
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={onContinue} className="h-9 flex-1 rounded-full bg-primary text-[12px] font-semibold text-primary-foreground transition-transform active:scale-[0.98]">
              Continue · {creditLabel(buildPrice(remaining, plan.level, plan.engine, ownKey))}
            </button>
            <button type="button" onClick={onCancel} className="spyda-glass h-9 rounded-full px-3.5 text-[12px] text-muted-foreground transition-colors hover:text-foreground">Done</button>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="spyda-ai-rise rounded-2xl border border-white/[0.08] bg-white/[0.035] p-3.5">
      <p className="flex items-center gap-2 text-[13px] font-semibold"><Sparkles className="h-4 w-4 text-primary" /> Before I build it</p>
      <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-muted-foreground">“{topic}”</p>

      <p className="mt-3.5 text-[12px] font-semibold">Who builds it?</p>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Who builds it">
        {ENGINES.map(item => (
          <button key={item.id} type="button" role="radio" aria-checked={engine === item.id} onClick={() => pickModel(item.model)}
            className={`flex flex-col items-center gap-1.5 rounded-2xl px-1 pb-2 pt-2.5 text-[11.5px] font-semibold transition-colors ${engine === item.id ? 'bg-primary/15 text-foreground' : 'bg-white/[0.045] text-muted-foreground hover:bg-white/[0.08] hover:text-foreground'}`}>
            <ModelMarks makers={item.makers} size={28} />{item.label}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">{ENGINES.find(item => item.id === engine)!.how}</p>

      <p className="mt-3.5 text-[12px] font-semibold">How many {noun}?</p>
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

      <p className="mt-3.5 text-[12px] font-semibold">How smart?</p>
      <div className="mt-1.5 space-y-1.5" role="radiogroup" aria-label="How smart">
        {BUILD_LEVELS.map(item => (
          <button key={item.id} type="button" role="radio" aria-checked={level === item.id} onClick={() => setLevel(item.id)}
            className={`spyda-glass flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors ${level === item.id ?'bg-primary/[0.08]':'hover:bg-white/[0.04]'}`}>
            <span className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${level === item.id ? 'border-primary' : 'border-white/30'}`}>
              {level === item.id ? <span className="h-1.5 w-1.5 rounded-full bg-primary" /> : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2 text-[12px] font-semibold">{item.label}<span className="text-[11px] font-medium text-muted-foreground">{perPage(item.id)}</span></span>
              <span className="block text-[10.5px] leading-4 text-muted-foreground">{builderName(engine, item.id)}. {item.note}</span>
            </span>
          </button>
        ))}
      </div>

      {existing ? (
        <label className="spyda-glass mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2">
          <input type="checkbox" checked={replace} onChange={event => setReplace(event.target.checked)} className="mt-0.5 h-3.5 w-3.5 accent-[hsl(var(--primary))]" />
          <span className="text-[11px] leading-4">
            <span className="block font-semibold">Replace the {existing} current {existing === 1 ? noun.slice(0, -1) : noun}</span>
            <span className="text-muted-foreground">Their text is not reused. Undo brings them back. Untick to add the new {noun} after them.</span>
          </span>
        </label>
      ) : null}

      <div className="mt-3 flex items-center justify-between rounded-xl bg-black/30 px-3 py-2">
        <span className="text-[11px] text-muted-foreground">{count} {noun} · {BUILD_LEVELS.find(item => item.id === level)?.label}</span>
        <span className="text-[13px] font-semibold">{creditLabel(price)}</span>
      </div>
      <p className="mt-1.5 text-[10.5px] leading-4 text-muted-foreground">{isFreePeriod() ? 'Free until January 31. No credits are taken.' : `Charged a few ${noun} at a time as they are written. Anything that fails is refunded, and stopping early costs only what was written.`}{!isFreePeriod() && ownKey && engine !== 'gpt' ? ' Claude runs on your own key, so Spyda only takes its small fee for that part.' : ''}</p>

      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => onStart({ pages: count, level, engine, replace: Boolean(existing) && replace })} className="h-9 flex-1 rounded-full bg-primary text-[12px] font-semibold text-primary-foreground transition-transform active:scale-[0.98]">
          Build {count} {noun}
        </button>
        <button type="button" onClick={onCancel} className="spyda-glass h-9 rounded-full px-3.5 text-[12px] text-muted-foreground transition-colors hover:text-foreground">
          Just edit
        </button>
      </div>
    </div>
  )
}
