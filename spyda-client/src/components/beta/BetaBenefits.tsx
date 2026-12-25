import { Award, BadgeCheck, Coins, Medal, Rocket, Users } from '../ui/icons'
import { RANKS, type BetaProgram } from '../../lib/beta'

const RANK_ICONS = { basic: BadgeCheck, junior: Medal, senior: Award }
const card = 'rounded-[24px] bg-white/[0.045] p-6'

/** What a tester gets: credits, phases, invites, early features and ranks. */
export default function BetaBenefits({ program }: { program: BetaProgram }) {
  const first = program.phases[0]?.credits ?? 0
  return (
    <>
      <section className="mx-auto max-w-6xl px-5 pb-20 sm:px-8" aria-labelledby="benefits-title">
        <h2 id="benefits-title" className="text-center font-heading text-[26px] font-semibold sm:text-[32px]">What you get for testing</h2>
        <p className="mx-auto mb-10 mt-2 max-w-xl text-center text-[14px] text-muted-foreground">Real credits to use in Spyda, for real testing. All you need is a Spyda account.</p>

        <div className="grid gap-4 md:grid-cols-3">
          <article className="relative overflow-hidden rounded-[24px] bg-[linear-gradient(135deg,#0f7a59_0%,#0b3d2e_60%,#0c1a15_100%)] p-6 sm:p-8 md:col-span-2">
            <Coins className="h-6 w-6 text-primary" aria-hidden />
            <p className="mt-6 font-heading text-[44px] font-semibold leading-none tracking-tight tabular-nums sm:text-[60px]">{first.toLocaleString()}</p>
            <h3 className="mt-2 font-heading text-[18px] font-semibold">Spyda Credits when you're accepted</h3>
            <p className="mt-1.5 max-w-md text-[13.5px] leading-relaxed text-white/75">Join, share one post on X, and they land in your wallet once we accept you, ready for your phase 1 test.</p>
          </article>
          <article className={`${card} flex flex-col justify-end sm:p-8 md:p-6`}>
            <Users className="mb-auto h-6 w-6 text-primary" aria-hidden />
            <p className="mt-6 font-heading text-[36px] font-semibold leading-none tabular-nums">+{program.referral.toLocaleString()}</p>
            <h3 className="mt-2 font-heading text-[16px] font-semibold">For each tester you bring</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">Share your link. When someone you invite is accepted, you get {program.referral.toLocaleString()} Spyda Credits.</p>
          </article>
        </div>

        <div className={`mt-4 ${card} sm:p-8`}>
          <h3 className="font-heading text-[18px] font-semibold">4 test phases, and each one pays</h3>
          <p className="mt-1 text-[13px] text-muted-foreground">Finish a phase and we add its credits to your wallet.</p>
          <ol className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">
            {program.phases.map(phase => (
              <li key={phase.phase}>
                <span aria-hidden className={`block h-1.5 rounded-full ${phase.open ? 'bg-primary' : 'bg-white/10'}`} />
                <p className="mt-3 text-[12px] font-semibold text-muted-foreground">Phase {phase.phase}</p>
                <p className="mt-0.5 font-heading text-[17px] font-semibold tabular-nums">{phase.credits ? `${phase.credits.toLocaleString()} credits` : 'Pays credits'}</p>
                <p className="mt-0.5 text-[12px] text-muted-foreground">{phase.open ? 'Open now' : phase.credits ? 'Opens later' : 'Amount shown when it opens'}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-20 sm:px-8" aria-labelledby="ranks-title">
        <h2 id="ranks-title" className="text-center font-heading text-[26px] font-semibold sm:text-[32px]">Grow from Basic to Senior</h2>
        <p className="mx-auto mb-10 mt-2 max-w-xl text-center text-[14px] text-muted-foreground">The Spyda team awards your rank, based on how you test.</p>
        <ol className="grid gap-4 md:grid-cols-3">
          {RANKS.map(rank => {
            const Icon = RANK_ICONS[rank.id], top = rank.id === 'senior'
            return (
              <li key={rank.id} className={`rounded-[24px] p-6 ${top ? 'bg-primary/[0.14]' : 'bg-white/[0.045]'}`}>
                <Icon className="h-7 w-7 text-primary" aria-hidden />
                <h3 className="mt-4 font-heading text-[18px] font-semibold">{rank.name}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{rank.line}</p>
                {top ? <p className="mt-4 inline-flex items-center gap-2 text-[13px] font-semibold text-primary"><Rocket className="h-4 w-4" aria-hidden /> First access to new features</p> : null}
              </li>
            )
          })}
        </ol>
      </section>
    </>
  )
}
