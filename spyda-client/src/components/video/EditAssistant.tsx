import { timedCues } from '../../lib/video/captions'
import { useEffect, useState } from 'react'
import BrandMentionMenu from '../brand/BrandMentionMenu'
import { SpydaAiHeader } from './SpydaAiPanel'
import { Check, Loader2, Sparkles } from '../ui/icons'
import { CUT_AI_CREDITS, hearEdit, stillTimes, speechClips, type SpeechSource } from '../../lib/video/cut-ai'
import { TITLE_STYLE_LABEL, editClipList, requestEditPlan, type EditPlan } from '../../lib/video/edit-ai'
import { TRANSITIONS } from '../../lib/video/renderer'
import { formatTime, type MediaItem, type VideoProject } from '../../lib/video/timeline'
import { supabase } from '../../lib/supabase'
import { creditLabel, isFreePeriod } from '../../lib/free-period'

const QUICK = [
  { label: 'Add captions', request: 'Add captions for all the speech.' },
  { label: 'Captions and an opening title', request: 'Add captions for all the speech, and a short opening title card that sums up the video.' },
  { label: 'Name the speaker', request: 'Add a lower third with the speaker’s name and role when they first appear (use what they say about themselves).' },
  { label: 'Chapter labels', request: 'Add a small label each time the topic changes, naming the new topic in two or three words.' },
  { label: 'Transitions to match the mood', request: 'Set transitions between the clips that match the mood and pace of the video.' },
]

type Step = 'listen' | 'transcribe' | 'look' | 'plan'
const STEPS: Array<{ id: Step; label: string }> = [
  { id: 'listen', label: 'Listening to your edit' },
  { id: 'transcribe', label: 'Writing down every word' },
  { id: 'look', label: 'Looking at the shots' },
  { id: 'plan', label: 'Claude Opus 5.5 is planning the edit' },
]

type Phase =
  | { step: 'ask' }
  | { step: 'working'; at: Step; progress: number }
  | { step: 'review'; plan: EditPlan }
  | { step: 'applied'; parts: string }

const transitionName = (id: string) => TRANSITIONS.find(item => item.id === id)?.name ?? id

/**
 * Spyda AI on the Edit page: captions from the transcript, titles and
 * transitions. Claude Opus 5.5 proposes them; you untick any you don't want
 * and apply the rest as one change that Ctrl+Z undoes.
 */
export default function EditAssistant({ initialRequest, project, media, captureStills, onApply, onSeek, onClose }: {
  initialRequest?: string
  project: VideoProject
  media: MediaItem[]
  captureStills: (times: number[]) => Promise<Array<{ t: number; image: string }>>
  onApply: (plan: EditPlan, use: { captions: boolean; titles: boolean[]; transitions: boolean[] }, parts: string) => void
  onSeek: (time: number) => void
  onClose: () => void
}) {
  const [request, setRequest] = useState(initialRequest ?? '')
  const [speech, setSpeech] = useState<SpeechSource>('video')
  const [language, setLanguage] = useState('')
  const [speakers, setSpeakers] = useState(false)
  const hasVoice = project.audio.some(t => t.lane === 'voice')
  const [phase, setPhase] = useState<Phase>({ step: 'ask' })
  const [error, setError] = useState('')
  const [useCaptions, setUseCaptions] = useState(true)
  const [useTitles, setUseTitles] = useState<boolean[]>([])
  const [useTransitions, setUseTransitions] = useState<boolean[]>([])
  const [showCaptions, setShowCaptions] = useState(false)
  const [signedIn, setSignedIn] = useState(true)
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session))) }, [])
  const source = hasVoice ? speech : 'video'
  const total = speechClips(project, source).total
  const clips = editClipList(project, media)
  const hasOldCaptions = project.titles.some(title => title.caption)

  const run = async () => {
    const ask = request.trim()
    if (!ask || !total) return
    setError('')
    try {
      const sound = await hearEdit(project, media, (at, progress) => setPhase({ step: 'working', at, progress }), source)
      setPhase({ step: 'working', at: 'look', progress: 0 })
      const frames = await captureStills(stillTimes({ start: 0, end: total }))
      setPhase({ step: 'working', at: 'plan', progress: 0 })
      const plan = await requestEditPlan({
        request: [ask, language.trim() && 'Include bilingual captions with a second line in ' + language.trim() + '.', speakers && 'Include speaker labels on captions where clear.'].filter(Boolean).join(' '), duration: total, words: sound.words, clips, frames,
        titles: project.titles.filter(title => !title.caption).map(title => ({ start: title.start, duration: title.duration, text: title.text })),
      })
      if (plan.billing) window.dispatchEvent(new CustomEvent('spyda:wallet', { detail: { balance: plan.billing.walletBalance } }))
      // Transitions only between clips that are still there.
      const result: EditPlan = { summary: plan.summary, captions: timedCues(plan.captions, sound.words), titles: plan.titles, transitions: plan.transitions.filter(item => item.after_clip >= 0 && item.after_clip < clips.length - 1) }
      setUseCaptions(true)
      setUseTitles(result.titles.map(() => true))
      setUseTransitions(result.transitions.map(() => true))
      setShowCaptions(false)
      setPhase({ step: 'review', plan: result })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Spyda AI could not plan the edit.')
      setPhase({ step: 'ask' })
    }
  }

  const working = phase.step === 'working'
  const stepIndex = working ? STEPS.findIndex(item => item.id === phase.at) : -1
  const plan = phase.step === 'review' ? phase.plan : null
  const chosen = plan ? {
    captions: useCaptions && plan.captions.length > 0,
    titles: useTitles.filter(Boolean).length,
    transitions: useTransitions.filter(Boolean).length,
  } : null
  const anything = Boolean(chosen && (chosen.captions || chosen.titles || chosen.transitions))
  const nothingPlanned = Boolean(plan && !plan.captions.length && !plan.titles.length && !plan.transitions.length)

  const apply = () => {
    if (!plan || !chosen || !anything) return
    const parts = [
      chosen.captions ? `${plan.captions.length} caption${plan.captions.length === 1 ? '' : 's'}` : '',
      chosen.titles ? `${chosen.titles} title${chosen.titles === 1 ? '' : 's'}` : '',
      chosen.transitions ? `${chosen.transitions} transition${chosen.transitions === 1 ? '' : 's'}` : '',
    ].filter(Boolean).join(', ')
    onApply(plan, { captions: useCaptions, titles: useTitles, transitions: useTransitions }, parts)
    setPhase({ step: 'applied', parts })
  }

  const row = (on: boolean, toggle: () => void, label: string, time: number, head: string, tag: string, sub: string) => (
    <li className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors ${on ? 'border-primary/25 bg-primary/[0.05]' : 'border-white/[0.06] opacity-60'}`}>
      <input type="checkbox" checked={on} aria-label={label} onChange={toggle} className="h-3.5 w-3.5 accent-[#9dfab0]" />
      <button type="button" onClick={() => onSeek(time)} title="Go there on the timeline" className="min-w-0 flex-1 text-left">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[11px] font-semibold text-foreground/90">{head}</span>
          <span className="shrink-0 rounded bg-white/[0.06] px-1 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">{tag}</span>
        </span>
        <span className="block truncate text-[10px] text-muted-foreground">{sub}</span>
      </button>
    </li>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SpydaAiHeader page="Edit" subtitle="Captions, titles and transitions by Claude Opus 5.5" busy={working} onClose={onClose} />

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {!project.clips.length ? (
          <p className="text-[11px] leading-5 text-muted-foreground">Put a clip on the timeline first. Spyda AI works on what is on the main track.</p>
        ) : phase.step === 'ask' || working ? (
          <div className="space-y-3">
            <fieldset disabled={working} className="space-y-2 rounded-xl border border-white/10 p-3 text-[11px]">
              <legend className="px-1 font-semibold">Caption options</legend>
              {hasVoice && <label className="flex items-center justify-between gap-2">Transcribe
                <select className="rounded bg-[#26262b] p-1.5" value={source} onChange={e => setSpeech(e.target.value as SpeechSource)}>
                  <option value="video">Main video</option><option value="voice">Voice-over</option><option value="both">Video + voice-over</option>
                </select>
              </label>}
              <input className="w-full rounded bg-white/5 p-2" value={language} maxLength={48} onChange={e => setLanguage(e.target.value)} aria-label="Second caption language" placeholder="Second language, e.g. French (optional)" />
              <label className="flex items-center gap-2"><input type="checkbox" checked={speakers} onChange={e => setSpeakers(e.target.checked)} /> Suggest speaker labels</label>
              {speakers && <p className="text-muted-foreground">Based on dialogue cues. Check names and speaker changes before applying.</p>}
            </fieldset>
            <div className="flex flex-wrap gap-1.5">
              {QUICK.map(item => (
                <button key={item.label} type="button" disabled={working} onClick={() => setRequest(item.request)} aria-pressed={request === item.request}
                  className={`spyda-glass rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors disabled:opacity-40 ${request === item.request ?'bg-primary/[0.12] text-primary':'text-muted-foreground hover:text-foreground'}`}>
                  {item.label}
                </button>
              ))}
            </div>

            <label className="block">
              <span className="sr-only">What should Spyda AI add?</span>
              <textarea value={request} disabled={working} onChange={event => setRequest(event.target.value)} rows={4} maxLength={2800}
                onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void run() }}
                placeholder="Tell Spyda AI what to add (type @brand/ to use a brand kit), e.g. “Captions for everything I say, and a title card at the start that says what the video is about.”"
                className="w-full resize-none rounded-xl border border-white/[0.08] bg-black/30 p-3 text-[12px] leading-5 outline-none placeholder:text-muted-foreground/70 focus:border-primary/50" />
            </label>
            {working ? null : <BrandMentionMenu draft={request} setDraft={setRequest} className="mt-1.5" />}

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
                <Sparkles className="h-4 w-4" /> Plan the edit · {creditLabel(CUT_AI_CREDITS)}
              </button>
            )}
            <p className="text-[10px] leading-4 text-muted-foreground">
              {signedIn ? `Nothing changes until you apply it.${isFreePeriod() ? '' : ' Credits are taken only when the plan is ready; if it fails, nothing is charged.'}` : 'Sign in to use Spyda AI.'}
            </p>
          </div>
        ) : plan ? (
          <div className="space-y-3">
            <p className="rounded-xl bg-white/[0.03] p-3 text-[12px] leading-5">{plan.summary}</p>

            {plan.captions.length ? (
              <div className="space-y-1">
                <div className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 ${useCaptions ? 'border-primary/25 bg-primary/[0.05]' : 'border-white/[0.06] opacity-60'}`}>
                  <input type="checkbox" checked={useCaptions} aria-label="Add the captions" onChange={() => setUseCaptions(on => !on)} className="h-3.5 w-3.5 accent-[#9dfab0]" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold">{plan.captions.length} caption{plan.captions.length === 1 ? '' : 's'}</p>
                    <p className="text-[10px] text-muted-foreground">{hasOldCaptions ? 'Replace all captions, including imported lines' : 'Timed to every word'}</p>
                  </div>
                  <button type="button" onClick={() => setShowCaptions(open => !open)} aria-expanded={showCaptions} className="rounded-md px-2 py-1 text-[10px] font-semibold text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">{showCaptions ? 'Hide' : 'Show'}</button>
                </div>
                {showCaptions ? (
                  <ul className="max-h-56 space-y-0.5 overflow-y-auto rounded-lg bg-black/20 p-1.5">
                    {plan.captions.map(item => (
                      <li key={`${item.start}-${item.text}`}>
                        <button type="button" onClick={() => onSeek(item.start)} className="flex w-full gap-2 rounded px-1.5 py-1 text-left hover:bg-white/[0.05]">
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{formatTime(item.start)}</span>
                          <span className="text-[11px] leading-4">{item.speaker && <b>{item.speaker} · </b>}{item.text}{item.translation && <span className="block text-primary">{item.translation}</span>}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {plan.titles.length ? (
              <div>
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Titles</p>
                <ul className="space-y-1">
                  {plan.titles.map((item, index) => row(
                    useTitles[index], () => setUseTitles(current => current.map((on, i) => (i === index ? !on : on))),
                    `Add the title “${item.text}”`, item.start, item.text.replace(/\n/g, ' · '), TITLE_STYLE_LABEL[item.style],
                    `${formatTime(item.start)} · ${item.reason}`,
                  ))}
                </ul>
              </div>
            ) : null}

            {plan.transitions.length ? (
              <div>
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Transitions</p>
                <ul className="space-y-1">
                  {plan.transitions.map((item, index) => row(
                    useTransitions[index], () => setUseTransitions(current => current.map((on, i) => (i === index ? !on : on))),
                    `Set ${transitionName(item.type)} after clip ${item.after_clip + 1}`, Math.max(0, (clips[item.after_clip]?.end ?? 0) - 1),
                    transitionName(item.type), `After clip ${item.after_clip + 1}`,
                    `${clips[item.after_clip]?.name ?? 'Clip'} · ${item.reason}`,
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setPhase({ step: 'ask' })} className="h-9 flex-1 rounded-lg bg-white/[0.06] text-[12px] font-semibold hover:bg-white/[0.1]">{nothingPlanned ? 'Back' : 'Discard'}</button>
              {nothingPlanned ? null : (
                <button type="button" onClick={apply} disabled={!anything} className="inline-flex h-9 flex-[2] items-center justify-center gap-1.5 rounded-lg bg-primary text-[12px] font-semibold text-primary-foreground disabled:opacity-40">
                  <Check className="h-3.5 w-3.5" /> Apply
                </button>
              )}
            </div>
          </div>
        ) : phase.step === 'applied' ? (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-[13px] font-semibold"><Check className="h-4 w-4 text-primary" /> Added {phase.parts}</p>
            <p className="text-[11px] leading-5 text-muted-foreground">Click any caption or title on the timeline to change its words or look. Press <b className="text-foreground">Ctrl+Z</b> to undo all of it.</p>
            <button type="button" onClick={() => { setRequest(''); setPhase({ step: 'ask' }) }} className="h-9 w-full rounded-lg bg-white/[0.06] text-[12px] font-semibold hover:bg-white/[0.1]">Ask for something else</button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
