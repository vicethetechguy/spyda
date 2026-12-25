import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, Copy, ExternalLink, Rocket } from '../ui/icons'
import BetaPost from './BetaPost'
import { GROUPS, betaInviteLink, fetchFeatures, rankName, type BetaMe, type BetaProgram, type EarlyFeature } from '../../lib/beta'
import { fetchMyReferral } from '../../lib/referral'

/** A tester's own standing on the beta page: rank, phases, invite link, new features. */
export default function TesterPanel({ me, program, preview = false, onChange, onEdit }: { me: BetaMe; program: BetaProgram; preview?: boolean; onChange: (me: BetaMe) => void; onEdit: () => void }) {
  const [code, setCode] = useState<string | null>(preview ? 'AB12CD34' : null)
  const [features, setFeatures] = useState<EarlyFeature[]>([])
  const [copied, setCopied] = useState(false)
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (preview) { setFeatures(me.rank === 'senior' ? [{ key: 'demo', title: 'Sample feature', note: 'Shown to Senior Testers first.', path: '/motion', stage: 'senior' }] : []); return }
    let active = true
    void fetchMyReferral().then(result => { if (active) setCode(result?.code ?? null) }).catch(() => undefined)
    void fetchFeatures().then(result => { if (active) setFeatures(result ?? []) }).catch(() => undefined)
    return () => { active = false }
  }, [me.rank, preview])

  if (me.removed) {
    return <section className="mx-auto max-w-4xl px-5 pb-16 sm:px-8"><p className="rounded-[24px] bg-white/[0.045] p-6 text-center text-[14px] text-muted-foreground">This account is no longer in the beta program.</p></section>
  }

  if (me.status !== 'accepted') {
    return (
      <section id="my-beta" aria-label="Your beta application" className="mx-auto max-w-[540px] scroll-mt-6 px-5 pb-20 sm:px-8">
        <div className="rounded-[28px] bg-[linear-gradient(150deg,rgba(157,250,176,0.13),rgba(255,255,255,0.045)_55%)] p-5 sm:p-7">
          <BetaPost me={me} credits={program.phases[0]?.credits ?? 0} preview={preview} onChange={onChange} onEdit={onEdit} />
        </div>
      </section>
    )
  }

  const link = code ? betaInviteLink(code) : ''
  const earned = me.awards.reduce((sum, award) => sum + award.credits, 0) + me.invite_credits
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 1800) } catch { field.current?.select() }
  }

  return (
    <section id="my-beta" aria-label="Your beta program" className="mx-auto max-w-4xl scroll-mt-6 px-5 pb-20 sm:px-8">
      <div className="rounded-[28px] bg-[linear-gradient(150deg,rgba(157,250,176,0.13),rgba(255,255,255,0.045)_55%)] p-5 text-left sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[13px] text-muted-foreground">You're in, @{me.handle}</p>
            <h2 className="mt-1 font-heading text-[26px] font-semibold leading-tight">{rankName(me.rank)}</h2>
            {me.rank ? null : <p className="mt-1 text-[13px] text-muted-foreground">The Spyda team gives your first rank once you start testing.</p>}
          </div>
          <div className="sm:text-right">
            <p className="font-heading text-[26px] font-semibold tabular-nums text-primary">{earned.toLocaleString()}</p>
            <p className="text-[12px] text-muted-foreground">credits earned from the beta</p>
          </div>
        </div>

        <ol className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {program.phases.map(phase => {
            const award = me.awards.find(item => item.phase === phase.phase)
            return (
              <li key={phase.phase} className={`rounded-2xl p-3.5 ${award ? 'bg-primary/[0.16]' : 'bg-black/25'}`}>
                <p className="flex items-center justify-between text-[12px] font-semibold">Phase {phase.phase} {award ? <Check className="h-4 w-4 text-primary" aria-hidden /> : null}</p>
                <p className="mt-1 text-[12px] text-muted-foreground">{award ? `${award.credits.toLocaleString()} credits paid` : phase.open ? `Open: ${phase.credits?.toLocaleString()} credits` : 'Not open yet'}</p>
              </li>
            )
          })}
        </ol>

        {link ? (
          <div className="mt-6">
            <h3 className="font-heading text-[16px] font-semibold">Invite a tester, get {program.referral.toLocaleString()} credits</h3>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <input ref={field} readOnly value={link} aria-label="Your beta invite link" onFocus={event => event.target.select()} className="h-11 min-w-0 flex-[1_1_220px] rounded-xl bg-black/35 px-3.5 text-[13px] outline-none max-sm:text-[16px]" />
              <button type="button" onClick={() => void copy()} className="inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-4 text-[13px] font-semibold text-primary-foreground sm:flex-none">
                {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} <span aria-live="polite">{copied ? 'Copied' : 'Copy link'}</span>
              </button>
            </div>
            <p className="mt-2 text-[12px] text-muted-foreground">{me.invited.toLocaleString()} {me.invited === 1 ? 'tester' : 'testers'} accepted through you so far.</p>
          </div>
        ) : null}

        <a href={GROUPS[me.track].url} target="_blank" rel="noreferrer" className="spyda-glass mt-6 inline-flex h-11 items-center gap-2 rounded-full px-5 text-[13px] font-semibold">Open {GROUPS[me.track].name} on WhatsApp <ExternalLink className="h-4 w-4" aria-hidden /></a>

        {features.length ? (
          <div className="mt-6">
            <h3 className="flex items-center gap-2 font-heading text-[16px] font-semibold"><Rocket className="h-4 w-4 text-primary" aria-hidden /> New features for you</h3>
            <ul className="mt-2.5 space-y-2">
              {features.map(feature => (
                <li key={feature.key} className="flex items-center gap-3 rounded-2xl bg-black/25 p-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold">{feature.title}{feature.stage === 'senior' ? <span className="ml-2 text-[11px] font-semibold text-primary">Early access</span> : null}</p>
                    {feature.note ? <p className="mt-0.5 text-[12.5px] text-muted-foreground">{feature.note}</p> : null}
                  </div>
                  {feature.path ? <Link to={feature.path} className="spyda-glass inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold">Try it <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  )
}
