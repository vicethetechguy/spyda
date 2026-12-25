import { useCallback, useEffect, useMemo, useState } from 'react'
import { spydaConfirm } from '../SpydaDialog'
import SpydaSelect from '../ui/SpydaSelect'
import { DEFAULT_PROGRAM, RANKS, adminBeta, featureKey, fetchFeatures, fetchProgram, type BetaPhase, type BetaProgram, type BetaRank, type BetaTester, type EarlyFeature, type FeatureStage } from '../../lib/beta'
import { Check, Loader2, Plus, RefreshCw, Search, ExternalLink, Trash2 } from '../ui/icons'

/** Admin → Beta program: ranks, phases and what they pay, and who gets a new feature first. */

const TRACK = { graphics: 'Graphics', motion: 'Motion', video: 'Video' }
const STAGES: { value: FeatureStage; label: string }[] = [
  { value: 'hidden', label: 'Hidden' },
  { value: 'senior', label: 'Senior Testers first' },
  { value: 'everyone', label: 'Everyone' },
]
const RANK_OPTIONS = [{ value: 'none', label: 'No rank yet' }, ...RANKS.map(rank => ({ value: rank.id as string, label: rank.name }))]
const field = 'h-10 rounded-lg border border-transparent bg-white/[0.06] px-3 text-sm outline-none focus:border-primary/60 max-sm:text-[16px]'
const quiet = 'spyda-glass inline-flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold disabled:opacity-40'

/** Sample testers for the local dev preview, where there is no admin sign-in. */
function sample(): BetaTester[] {
  const base = { status: 'accepted' as const, post_url: null, posted_at: null, removed: false, joined_at: new Date().toISOString(), referred_by: null }
  return [
    { ...base, user_id: '4', email: 'sade@example.com', x_handle: 'sade_makes', track: 'graphics', rank: null, phases: [], credits: 0, invited: 0, feedback: 0, status: 'review', post_url: 'https://x.com/sade_makes/status/1234567890', posted_at: new Date().toISOString() },
    { ...base, user_id: '5', email: 'dan@example.com', x_handle: 'dan_cuts', track: 'video', rank: null, phases: [], credits: 0, invited: 0, feedback: 0, status: 'posting' },
    { ...base, user_id: '1', email: 'ada@example.com', x_handle: 'ada_designs', track: 'graphics', rank: 'senior', phases: [1, 2], credits: 9000, invited: 2, feedback: 14 },
    { ...base, user_id: '2', email: 'a.very.long.address.for.testing@example-company.com', x_handle: 'tobi_motion', track: 'motion', rank: 'basic', phases: [1], credits: 5000, invited: 0, referred_by: 'ada_designs', feedback: 2 },
    { ...base, user_id: '3', email: 'kemi@example.com', x_handle: 'kemi', track: 'video', rank: null, phases: [1], credits: 5000, invited: 0, feedback: 0, removed: true },
  ]
}

const SAMPLE_PROGRAM: BetaProgram = { ...DEFAULT_PROGRAM, phases: DEFAULT_PROGRAM.phases.map(phase => phase.phase === 2 ? { ...phase, credits: 4000, open: true } : phase) }

export function AdminBeta({ preview = false }: { preview?: boolean }) {
  const [testers, setTesters] = useState<BetaTester[]>([])
  const [program, setProgram] = useState<BetaProgram>(DEFAULT_PROGRAM)
  const [amounts, setAmounts] = useState<Record<number, string>>({})
  const [features, setFeatures] = useState<EarlyFeature[]>([])
  const [draft, setDraft] = useState({ title: '', note: '', path: '' })
  const [declining, setDeclining] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [people, rules, list] = preview
        ? [sample(), SAMPLE_PROGRAM, [] as EarlyFeature[]]
        : await Promise.all([adminBeta.testers(), fetchProgram(), fetchFeatures()])
      setTesters((people ?? []).map(person => ({ ...person, status: person.status ?? 'accepted' })))
      setProgram(rules)
      setAmounts(Object.fromEntries(rules.phases.map(phase => [phase.phase, phase.credits ? String(phase.credits) : ''])))
      setFeatures(list ?? [])
      setError('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load the beta program.')
    } finally {
      setLoading(false)
    }
  }, [preview])
  useEffect(() => { void load() }, [load])

  /** Runs one change, says what happened, then reads the real state back. */
  const run = async (id: string, work: () => Promise<unknown>, done: string) => {
    if (busy) return false
    setBusy(id)
    setError('')
    setNotice('')
    try {
      if (!preview) { await work(); await load() }
      setNotice(preview ? 'Preview only: nothing was saved.' : done)
      return true
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That did not save. Try again.')
      return false
    } finally {
      setBusy('')
    }
  }

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase().replace(/^@/, '')
    return testers.filter(tester => tester.status === 'accepted' && (!needle || `${tester.email} ${tester.x_handle}`.toLowerCase().includes(needle)))
  }, [query, testers])

  const savePhase = async (phase: BetaPhase, open: boolean) => {
    const credits = Number(amounts[phase.phase])
    if (!Number.isInteger(credits) || credits < 1 || credits > 100_000) { setError(`Enter what phase ${phase.phase} pays, from 1 to 100,000 credits.`); return }
    await run(`phase-${phase.phase}`, () => adminBeta.savePhase({ phase: phase.phase, credits, open }), `Phase ${phase.phase} saved: ${credits.toLocaleString()} credits, ${open ? 'open' : 'closed'}.`)
  }

  const award = async (tester: BetaTester, phase: BetaPhase) => {
    const credits = (phase.credits ?? 0).toLocaleString()
    if (!await spydaConfirm({ title: `Award phase ${phase.phase}?`, message: `@${tester.x_handle} gets ${credits} Spyda Credits now. This can't be undone.`, confirmLabel: `Send ${credits} credits` })) return
    await run(tester.user_id, () => adminBeta.award(tester.user_id, phase.phase), `@${tester.x_handle} got ${credits} credits for phase ${phase.phase}.`)
  }

  const addFeature = async () => {
    const key = featureKey(draft.title), path = draft.path.trim()
    if (key.length < 2) { setError('Give the feature a name.'); return }
    if (path && !/^\/[A-Za-z0-9]/.test(path)) { setError('The page must be inside Spyda and start with /, like /motion.'); return }
    if (features.some(feature => feature.key === key)) { setError('A feature with that name is already in the list.'); return }
    if (await run('feature', () => adminBeta.saveFeature({ key, title: draft.title, note: draft.note, path, stage: 'senior' }), `${draft.title.trim()} is open to Senior Testers.`)) setDraft({ title: '', note: '', path: '' })
  }

  const active = testers.filter(tester => !tester.removed && tester.status === 'accepted')
  const waiting = testers.filter(tester => !tester.removed && tester.status === 'review').sort((a, b) => (a.posted_at ?? '').localeCompare(b.posted_at ?? ''))
  const unfinished = testers.filter(tester => !tester.removed && (tester.status === 'posting' || tester.status === 'declined')).length

  const accept = async (tester: BetaTester) => {
    const credits = (program.phases[0]?.credits ?? 0).toLocaleString()
    if (!await spydaConfirm({ title: `Accept @${tester.x_handle}?`, message: `They get ${credits} Spyda Credits now${tester.referred_by ? `, and @${tester.referred_by} gets ${program.referral.toLocaleString()} for inviting them` : ''}. This can't be undone.`, confirmLabel: 'Accept' })) return
    await run(tester.user_id, () => adminBeta.review(tester.user_id, true), `@${tester.x_handle} is in the beta.`)
  }
  const decline = async (tester: BetaTester) => {
    if (await run(tester.user_id, () => adminBeta.review(tester.user_id, false, reason.trim()), `@${tester.x_handle} was asked to share again.`)) { setDeclining(null); setReason('') }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-semibold">Beta program</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {active.length.toLocaleString()} {active.length === 1 ? 'tester' : 'testers'} · {active.filter(tester => tester.rank === 'senior').length} Senior · {waiting.length} to check · {testers.reduce((sum, tester) => sum + tester.credits, 0).toLocaleString()} credits given
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={Boolean(busy) || loading} onClick={() => void run('joining', () => adminBeta.setJoining(!program.open), program.open ? 'Joining is paused.' : 'Joining is open.')} className={quiet}>{program.open ? 'Pause joining' : 'Open joining'}</button>
          <button type="button" onClick={() => void load()} className={quiet}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
        </div>
      </div>

      {error ? <p role="alert" className="rounded-lg bg-destructive/15 px-4 py-3 text-sm text-red-200">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg bg-primary/[0.1] px-4 py-3 text-sm text-primary">{notice}</p> : null}

      <section aria-labelledby="beta-waiting">
        <h3 id="beta-waiting" className="font-heading text-base font-semibold">Posts to check</h3>
        <p className="mt-1 text-sm text-muted-foreground">Open each post on X and look at its views, likes and account. Accept the ones from real, active accounts.{unfinished ? ` ${unfinished} more ${unfinished === 1 ? 'person has' : 'people have'} not sent a post yet.` : ''}</p>
        <div className="mt-3 space-y-2">
          {!waiting.length ? <p className="rounded-xl bg-white/[0.04] px-4 py-6 text-center text-sm text-muted-foreground">No posts are waiting.</p> : null}
          {waiting.map(tester => (
            <article key={tester.user_id} className="rounded-xl bg-primary/[0.07] p-4">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <div className="min-w-0 flex-[1_1_240px]">
                  <p className="truncate text-sm font-semibold">@{tester.x_handle} <span className="font-normal text-muted-foreground">· {TRACK[tester.track]}</span></p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground" title={tester.email}>{tester.email}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Sent {tester.posted_at ? new Date(tester.posted_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'just now'}{tester.referred_by ? ` · invited by @${tester.referred_by}` : ''}</p>
                </div>
                <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                  {tester.post_url ? <a href={tester.post_url} target="_blank" rel="noreferrer" className={quiet}>Open post <ExternalLink className="h-4 w-4" /></a> : null}
                  <button type="button" disabled={Boolean(busy)} onClick={() => void accept(tester)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-40"><Check className="h-4 w-4" /> Accept</button>
                  <button type="button" disabled={Boolean(busy)} onClick={() => { setDeclining(current => current === tester.user_id ? null : tester.user_id); setReason('') }} className={quiet}>Decline</button>
                </div>
              </div>
              {declining === tester.user_id ? (
                <form onSubmit={event => { event.preventDefault(); void decline(tester) }} className="mt-3 flex flex-wrap gap-2">
                  <input autoFocus value={reason} maxLength={300} onChange={event => setReason(event.target.value)} placeholder="Reason they will see (optional)" aria-label="Reason they will see" className={`${field} flex-[1_1_220px]`} />
                  <button type="submit" disabled={Boolean(busy)} className={quiet}>Ask them to share again</button>
                </form>
              ) : null}
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="beta-phases">
        <h3 id="beta-phases" className="font-heading text-base font-semibold">Phases</h3>
        <p className="mt-1 text-sm text-muted-foreground">Phase 1 is paid when you accept someone. Open the others when you are ready, then award each tester who finishes.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {program.phases.map(phase => (
            <form key={phase.phase} onSubmit={event => { event.preventDefault(); void savePhase(phase, phase.open) }} className="rounded-xl bg-white/[0.04] p-4">
              <p className="flex items-center justify-between text-sm font-semibold">Phase {phase.phase} <span className={phase.open ? 'text-primary' : 'text-muted-foreground'}>{phase.open ? 'Open' : 'Closed'}</span></p>
              <label className="mt-3 block text-xs text-muted-foreground">Credits it pays
                <input inputMode="numeric" value={amounts[phase.phase] ?? ''} onChange={event => setAmounts(current => ({ ...current, [phase.phase]: event.target.value.replace(/\D/g, '') }))} placeholder="Not set" className={`${field} mt-1.5 w-full text-foreground`} />
              </label>
              <div className={`mt-3 grid gap-2 ${phase.phase === 1 ? '' : 'grid-cols-2'}`}>
                <button type="submit" disabled={Boolean(busy) || amounts[phase.phase] === String(phase.credits ?? '')} className={quiet}>Save</button>
                {phase.phase === 1 ? null : <button type="button" disabled={Boolean(busy)} onClick={() => void savePhase(phase, !phase.open)} className={quiet}>{phase.open ? 'Close' : 'Open'}</button>}
              </div>
            </form>
          ))}
        </div>
      </section>

      <section aria-labelledby="beta-testers">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="beta-testers" className="font-heading text-base font-semibold">Testers</h3>
          <label className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Find by email or X handle" aria-label="Find a tester" className={`${field} w-full pl-9`} />
          </label>
        </div>
        <div className="mt-3 space-y-2">
          {loading && !testers.length ? <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-primary" /> : null}
          {!loading && !shown.length ? <p className="rounded-xl bg-white/[0.04] px-4 py-10 text-center text-sm text-muted-foreground">{query ? 'No tester matches that.' : 'No accepted testers yet. Share spydadesign.xyz/beta to invite the first ones.'}</p> : null}
          {shown.map(tester => {
            const next = program.phases.find(phase => phase.open && phase.credits && !tester.phases.includes(phase.phase))
            return (
              <article key={tester.user_id} className={`flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl bg-white/[0.04] p-4 ${tester.removed ? 'opacity-55' : ''}`}>
                <div className="min-w-0 flex-[1_1_240px]">
                  <p className="truncate text-sm font-semibold"><a href={`https://x.com/${tester.x_handle}`} target="_blank" rel="noreferrer" className="hover:text-primary">@{tester.x_handle}</a> <span className="font-normal text-muted-foreground">· {TRACK[tester.track]}</span></p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground" title={tester.email}>{tester.email}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Phases done: {tester.phases.join(', ') || 'none'} · {tester.feedback} feedback {tester.feedback === 1 ? 'note' : 'notes'} · {tester.invited} invited · {tester.credits.toLocaleString()} credits
                    {tester.referred_by ? ` · invited by @${tester.referred_by}` : ''}
                  </p>
                </div>
                {tester.removed ? (
                  <button type="button" disabled={Boolean(busy)} onClick={() => void run(tester.user_id, () => adminBeta.setRemoved(tester.user_id, false), `@${tester.x_handle} is back in the program.`)} className={quiet}>Put back</button>
                ) : (
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <SpydaSelect ariaLabel={`Rank of @${tester.x_handle}`} value={tester.rank ?? 'none'} options={RANK_OPTIONS} disabled={Boolean(busy)}
                      onChange={value => void run(tester.user_id, () => adminBeta.setRank(tester.user_id, value === 'none' ? null : value as BetaRank), `@${tester.x_handle}: ${RANK_OPTIONS.find(option => option.value === value)?.label}.`)}
                      className="spyda-glass h-10 w-40 rounded-lg px-3 text-sm font-semibold" />
                    {next ? <button type="button" disabled={Boolean(busy)} onClick={() => void award(tester, next)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-40">{busy === tester.user_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Award phase {next.phase}</button> : null}
                    <button type="button" disabled={Boolean(busy)} onClick={() => void spydaConfirm({ title: `Remove @${tester.x_handle}?`, message: 'They stop earning beta credits and lose early access. Credits they already have stay theirs.', confirmLabel: 'Remove', danger: true }).then(yes => { if (yes) void run(tester.user_id, () => adminBeta.setRemoved(tester.user_id, true), `@${tester.x_handle} was removed.`) })} className={quiet}>Remove</button>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      </section>

      <section aria-labelledby="beta-features">
        <h3 id="beta-features" className="font-heading text-base font-semibold">New features</h3>
        <p className="mt-1 text-sm text-muted-foreground">A new feature goes to Senior Testers first, on their beta page. Open it to everyone when it is ready.</p>
        <form onSubmit={event => { event.preventDefault(); void addFeature() }} className="mt-3 flex flex-wrap gap-2">
          <input value={draft.title} maxLength={80} onChange={event => setDraft(current => ({ ...current, title: event.target.value }))} placeholder="Feature name" aria-label="Feature name" className={`${field} flex-[1_1_160px]`} />
          <input value={draft.note} maxLength={300} onChange={event => setDraft(current => ({ ...current, note: event.target.value }))} placeholder="What to try" aria-label="What to try" className={`${field} flex-[2_1_220px]`} />
          <input value={draft.path} maxLength={120} onChange={event => setDraft(current => ({ ...current, path: event.target.value }))} placeholder="Page, like /motion" aria-label="Page it opens" className={`${field} flex-[1_1_140px]`} />
          <button type="submit" disabled={Boolean(busy) || !draft.title.trim()} className={quiet}><Plus className="h-4 w-4" /> Add for Senior Testers</button>
        </form>
        <ul className="mt-3 space-y-2">
          {features.map(feature => (
            <li key={feature.key} className="flex flex-wrap items-center gap-3 rounded-xl bg-white/[0.04] p-4">
              <div className="min-w-0 flex-[1_1_220px]">
                <p className="text-sm font-semibold">{feature.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{[feature.note, feature.path].filter(Boolean).join(' · ') || 'No description'}</p>
              </div>
              <SpydaSelect ariaLabel={`Who gets ${feature.title}`} value={feature.stage} options={STAGES} disabled={Boolean(busy)}
                onChange={stage => void run(feature.key, () => adminBeta.saveFeature({ ...feature, stage }), `${feature.title}: ${STAGES.find(item => item.value === stage)?.label}.`)}
                className="spyda-glass h-10 w-48 rounded-lg px-3 text-sm font-semibold" />
              <button type="button" disabled={Boolean(busy)} aria-label={`Delete ${feature.title}`} title="Delete" onClick={() => void run(feature.key, () => adminBeta.deleteFeature(feature.key), `${feature.title} was deleted from the list.`)} className={quiet}><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
