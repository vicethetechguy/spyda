import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SPYDA_TIERS, spydaFor, spydaRate } from '../../lib/rewards'
import {
  ArrowDown,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Coins,
  Cpu,
  Gauge,
  Gift,
  Globe2,
  Layers3,
  LockKeyhole,
  Network,
  Rocket,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
  Wallet,
  Zap,
} from '../ui/icons'

const chapters = [
  { id: 'vision', number: '01', label: 'The vision' },
  { id: 'product', number: '02', label: 'The product' },
  { id: 'credits-model', number: '03', label: 'Free to use' },
  { id: 'reward-loop', number: '04', label: 'Proof of use' },
  { id: 'billion-mission', number: '05', label: 'The billion mission' },
  { id: 'token-design', number: '06', label: 'Token design' },
  { id: 'architecture', number: '07', label: 'Infrastructure' },
  { id: 'roadmap', number: '08', label: 'Roadmap' },
  { id: 'trust', number: '09', label: 'Trust and risk' },
]

/** What is live in Spyda today. */
const productPillars = [
  ['Spyda AI', 'A chat that turns a design you like into yours from plain words, typed or spoken, with the credit cost confirmed before anything is generated.'],
  ['Canvas mode', 'A pro flyer editor: layers, selection, groups, alignment, smart guides, typography with line and paragraph spacing, effects, animation and undo.'],
  ['Magic Layers', 'Splits a flat flyer into live text, its subject, its logos and a filled-in background, all in the browser, with one-step undo.'],
  ['Video editor', 'A timeline editor with 12 colour controls, 19 effects, 15 transitions, animated titles, music, transforms and MP4 export with sound.'],
  ['Motion by Claude', 'Claude Opus 5.5 turns a reference into a short animation for posts, stories and reels, revised by follow-up messages.'],
  ['Download compressor', 'Graphics and video come out up to 90% smaller while staying visually identical, checked against the original before it is kept.'],
  ['Marketplace', 'Creators list flyers and motion designs at their own price in Spyda credits; buyers pay the creator directly in credits.'],
  ['Rewards', 'A welcome reward, community tasks that pay credits, coupons, and SPYDA accrued from every eligible credit spent.'],
]

/** What Spyda credits pay for. Using Spyda is free. */
const creditPrices = [
  ['Using every editor and tool', 'Free'],
  ['Downloading a flyer, animation or video', '100 credits'],
  ['Downloading the same project again, on any device', 'Free'],
  ['Compressor on a download (only when it saves space)', '+50 credits'],
  ['AI generation: Qwen 3.8 27B + GPT-Image 2.6', '20 credits'],
  ['AI generation: GPT-6.2 Sol + GPT-Image 2.6', '30 credits'],
  ['AI generation: GPT-6.3 Astra + GPT-Image 2.6', '60 credits'],
  ['Motion design by Claude Opus 5.5', '1,500 credits'],
  ['Ebooks and slides by GPT, per page: Standard / Advanced / Expert', '5 / 20 / 35 credits'],
  ['Ebooks and slides by Claude, per page', '40 / 55 / 85 credits'],
  ['Ebooks and slides by GPT and Claude together, per page', '50 / 70 / 145 credits'],
  ['Magic Layers Standard (runs on your device)', 'Free'],
  ['Magic Layers Pro: Claude / GPT', '150 / 300 credits'],
  ['Magic Layers Ultra: Claude and GPT together', '700 credits'],
  ['Magic Layers AI background repair', '100 credits'],
  ['AI generation with your own API key', '5 credits'],
  ['Listing a design on the marketplace', '5 credits'],
]

const launchMilestones = [
  { value: '1M', label: 'First signal' },
  { value: '10M', label: 'Growing network' },
  { value: '100M', label: 'Creator economy' },
  { value: '500M', label: 'Launch readiness' },
  { value: '1B', label: 'Community trigger' },
]

const roadmap = [
  {
    phase: 'Live',
    title: 'Useful before tokenization',
    copy: 'Spyda solves the design problem first: Spyda AI, Canvas mode with Magic Layers, the Video editor, motion by Claude, the download compressor, the marketplace, wallet recharges from $1, rewards and BYOK.',
  },
  {
    phase: 'Ledger',
    title: 'Verifiable proof of use',
    copy: 'Eligible credit consumption is recorded in an auditable reward ledger. Each user can see the activity that produces their pre-launch SPYDA balance.',
  },
  {
    phase: 'Scale',
    title: 'One billion earned together',
    copy: 'The community works toward 1 billion cumulative, user-earned SPYDA allocations while security, utility, legal, and network infrastructure mature.',
  },
  {
    phase: 'Launch',
    title: 'The Spyda economy goes on-chain',
    copy: 'After the community trigger and readiness gates are satisfied, eligible recorded balances become claimable under the published launch terms.',
  },
]

const utilityItems = [
  ['Create', 'Use SPYDA for eligible design intelligence, generation, QA, and premium creative tools.'],
  ['Participate', 'Unlock ecosystem access, creator programs, challenges, and contribution rewards.'],
  ['Exchange', 'Support future marketplace settlement between creators, brands, and design-service providers.'],
  ['Govern', 'Participate in bounded product and ecosystem decisions when decentralized governance is useful.'],
]

function SpydaTokenIcon({ className = '' }: { className?: string }) {
  return <img src="/assets/spyda-credit.png" alt="" aria-hidden="true" className={`shrink-0 object-contain ${className}`} />
}

/**
 * A feature icon on a lit glass tile: a gradient hairline rim, a soft inner
 * highlight and a green glow under a duotone glyph.
 */
function IconTile({ icon: Glyph }: { icon: typeof Wallet }) {
  return (
    <span className="relative inline-flex h-11 w-11 items-center justify-center rounded-[14px] bg-[linear-gradient(150deg,rgba(157,250,176,0.55),rgba(136,168,255,0.18)_45%,rgba(255,255,255,0.06))] p-px shadow-[0_10px_28px_rgba(157,250,176,0.12)]">
      <span className="flex h-full w-full items-center justify-center rounded-[13px] bg-[radial-gradient(circle_at_30%_20%,rgba(157,250,176,0.22),transparent_60%),linear-gradient(180deg,#141a19,#0b0e0e)] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
        <Glyph className="h-[22px] w-[22px] text-primary drop-shadow-[0_0_8px_rgba(157,250,176,0.35)]" />
      </span>
    </span>
  )
}

function WhitepaperChapter({
  id,
  number,
  eyebrow,
  title,
  children,
}: {
  id: string
  number: string
  eyebrow: string
  title: string
  children: ReactNode
}) {
  return (
    <section id={id} data-whitepaper-chapter className="scroll-mt-28 border-t border-white/[0.08] py-12 sm:py-16">
      <div className="grid gap-8 lg:grid-cols-[190px_minmax(0,1fr)] lg:gap-12">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Mission {number}</p>
          <p className="mt-2 text-sm text-muted-foreground">{eyebrow}</p>
        </div>
        <div className="min-w-0">
          <h2 className="max-w-3xl font-heading text-2xl font-semibold leading-tight sm:text-4xl">{title}</h2>
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </section>
  )
}

export function WhitepaperView() {
  const [activeChapter, setActiveChapter] = useState(0)
  const [creditSpend, setCreditSpend] = useState('1000')
  const [signupNumber, setSignupNumber] = useState('500')
  const normalizedCredits = Math.max(0, Math.min(1_000_000_000, Number(creditSpend) || 0))
  const normalizedRank = Math.max(1, Math.floor(Number(signupNumber) || 1))
  const earnedSpyda = spydaFor(normalizedCredits, normalizedRank)
  const simulatedRate = spydaRate(normalizedRank)
  const articleRef = useRef<HTMLElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const [readingProgress, setReadingProgress] = useState(0)

  // The line follows the scroll position itself, not the chapter, so it moves
  // as the reader moves and fills exactly when they reach the end.
  useEffect(() => {
    const article = articleRef.current
    if (!article) return
    let scroller: HTMLElement | null = article.parentElement
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
    const target: HTMLElement | Window = scroller || window
    let frame = 0

    const measure = () => {
      frame = 0
      const viewport = scroller ? scroller.clientHeight : window.innerHeight
      const top = scroller ? scroller.getBoundingClientRect().top : 0
      const rect = article.getBoundingClientRect()
      const travel = rect.height - viewport
      const read = travel > 0 ? (top - rect.top) / travel : 1
      const ratio = Math.min(1, Math.max(0, read))
      if (barRef.current) barRef.current.style.transform = `scaleX(${ratio})`
      setReadingProgress(Math.round(ratio * 100))
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }

    measure()
    target.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    resize?.observe(article)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      target.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      resize?.disconnect()
    }
  }, [])

  useEffect(() => {
    const sections = chapters
      .map(chapter => document.getElementById(chapter.id))
      .filter((section): section is HTMLElement => Boolean(section))
    if (!sections.length || typeof IntersectionObserver === 'undefined') return

    const observer = new IntersectionObserver(entries => {
      const visible = entries
        .filter(entry => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
      if (!visible) return
      const index = chapters.findIndex(chapter => chapter.id === visible.target.id)
      if (index >= 0) setActiveChapter(index)
    }, { rootMargin: '-20% 0px -55% 0px', threshold: [0.1, 0.35, 0.6] })

    sections.forEach(section => observer.observe(section))
    return () => observer.disconnect()
  }, [])

  const goToChapter = (index: number) => {
    setActiveChapter(index)
    document.getElementById(chapters[index].id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <article ref={articleRef} className="min-h-full bg-[#080a0a] text-foreground">
      <div className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#080a0a]/95 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[1240px] items-center gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <div className="hidden items-center gap-2 text-xs font-semibold sm:flex"><BookOpen className="h-4 w-4 text-primary" /> Whitepaper journey</div>
          <div className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex min-w-max items-center gap-1">
              {chapters.map((chapter, index) => (
                <button key={chapter.id} type="button" onClick={() => goToChapter(index)} className={`h-8 rounded-md px-3 text-[10px] font-semibold uppercase transition-colors ${activeChapter === index ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-white/[0.05] hover:text-foreground'}`}>
                  {chapter.number} {chapter.label}
                </button>
              ))}
            </div>
          </div>
          <span className="shrink-0 text-[10px] font-semibold tabular-nums text-primary" aria-live="off">{readingProgress === 100 ? 'Done' : `${readingProgress}%`}</span>
        </div>
        <div className="h-[3px] bg-white/[0.05]" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={readingProgress}>
          <div ref={barRef} className="h-full origin-left bg-[linear-gradient(90deg,#9dfab0,#88a8ff,#ff8f5c)] shadow-[0_0_12px_rgba(157,250,176,0.45)] will-change-transform" style={{ transform: 'scaleX(0)' }} />
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1240px] px-4 sm:px-6 lg:px-8">
        <header className="relative overflow-hidden py-14 sm:py-20 lg:py-24">
          <div className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,#9dfab0,transparent)] opacity-70" />
          <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1.12fr)_minmax(330px,.72fr)]">
            <div>
              <div className="inline-flex items-center gap-2 rounded-md border border-primary/20 bg-primary/[0.06] px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-primary"><Sparkles className="h-3.5 w-3.5" /> Spyda Economy Whitepaper / Version 3.0</div>
              <h1 className="mt-7 max-w-4xl font-heading text-4xl font-semibold leading-[1.03] sm:text-6xl lg:text-[70px]">Design should build your future, not only drain your budget.</h1>
              <p className="mt-6 max-w-2xl text-base leading-8 text-muted-foreground sm:text-lg">Spyda is free to use, with no subscriptions now or ever. It helps people create premium flyers, animations and videos faster, charges Spyda credits only for downloads and AI, and turns eligible usage into participation in the economy they are helping to build.</p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => goToChapter(1)} className="inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5">Explore the reward loop <ArrowDown className="h-4 w-4" /></button>
                <div className="inline-flex h-11 items-center gap-2 rounded-lg border border-white/[0.09] bg-surface px-4 text-sm text-muted-foreground"><ShieldCheck className="h-4 w-4 text-primary" /> Utility first. Community earned.</div>
              </div>
            </div>

            <div className="relative overflow-hidden rounded-lg border border-white/10 bg-[linear-gradient(145deg,#121718_0%,#162d29_48%,#315f74_100%)] p-6 shadow-[0_32px_90px_rgba(0,0,0,.36)] sm:p-7">
              <div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/55">Community launch protocol</p><p className="mt-2 text-sm text-white/80">The billion-SPYDA mission</p></div><div className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/20"><SpydaTokenIcon className="h-7 w-7" /></div></div>
              <div className="my-9"><p className="font-heading text-5xl font-semibold text-white sm:text-6xl">1B</p><p className="mt-2 text-sm font-medium text-[#9dfab0]">user-earned SPYDA target</p></div>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-y border-white/10 py-5 text-center"><div><p className="font-heading text-2xl font-semibold text-white">1,000</p><p className="mt-1 text-[10px] uppercase text-white/50">credits spent</p></div><ArrowRight className="h-5 w-5 text-[#9dfab0]" /><div><p className="font-heading text-2xl font-semibold text-white">up to 10,000</p><p className="mt-1 text-[10px] uppercase text-white/50">SPYDA accrued</p></div></div>
              <p className="mt-5 text-xs leading-5 text-white/55">The live community total will appear when the audited reward ledger is activated. Spyda will not display invented progress.</p>
            </div>
          </div>
        </header>

        <WhitepaperChapter id="vision" number="01" eyebrow="The vision" title="People already pay to create. Spyda lets that activity count for something more.">
          <div className="grid gap-7 lg:grid-cols-[1fr_280px]">
            <div className="space-y-5 text-sm leading-7 text-muted-foreground sm:text-base sm:leading-8">
              <p>Good design is expensive in more ways than one. People pay designers, pay monthly for several design tools, purchase assets, spend model credits, and lose hours rebuilding layouts that already work. The result may be beautiful, but the value usually moves in only one direction: away from the person doing the work.</p>
              <p>Spyda changes that relationship. The product begins with a practical promise: start from a design you already like, make it yours by chat or by hand, animate it, cut it into a video, and download it, all in one place and without a subscription. The network vision adds a second promise: eligible usage becomes a visible record of participation.</p>
              <p>Every person who uses Spyda helps improve demand, strengthen the creative network, and move the ecosystem closer to launch. The goal is not to attach a token to an empty idea. The goal is to build a useful creative product first, then let the people who create its momentum share in the economy around it.</p>
            </div>
            <div className="grid gap-2">
              {[['Less waste', 'Keep the structure that already works.'], ['Better output', 'Make smaller, controlled design changes.'], ['Shared upside', 'Turn eligible usage into accrued participation.']].map(([title, copy], index) => (
                <div key={title} className="rounded-lg border border-white/[0.08] bg-surface p-4 transition-colors hover:border-primary/25 hover:bg-primary/[0.035]"><span className="text-[10px] font-semibold text-primary">0{index + 1}</span><h3 className="mt-2 text-sm font-semibold">{title}</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">{copy}</p></div>
              ))}
            </div>
          </div>
        </WhitepaperChapter>

        <WhitepaperChapter id="product" number="02" eyebrow="The product" title="One creative studio for flyers, motion and video, built to be useful before anything else.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {productPillars.map(([title, copy], index) => (
              <div key={title} className="rounded-lg border border-white/[0.08] bg-surface p-5 transition-colors hover:border-primary/25 hover:bg-primary/[0.035]"><span className="text-[10px] font-semibold text-primary">{String(index + 1).padStart(2, '0')}</span><h3 className="mt-2 text-sm font-semibold">{title}</h3><p className="mt-2 text-xs leading-5 text-muted-foreground">{copy}</p></div>
            ))}
          </div>
          <p className="mt-6 max-w-3xl text-sm leading-7 text-muted-foreground">Heavy work runs on the user&apos;s own device wherever it can: Magic Layers, the video renderer and the compressor all run in the browser, so media stays private and Spyda stays fast and affordable.</p>
        </WhitepaperChapter>

        <WhitepaperChapter id="credits-model" number="03" eyebrow="Free to use" title="No subscriptions, now or ever. You pay in Spyda credits only for what you take with you.">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="space-y-5 text-sm leading-7 text-muted-foreground sm:text-base sm:leading-8">
              <p>Spyda has no plans, tiers or monthly fees. Every editor and tool is free to open and use: design, edit, animate and preview as much as you like. Spyda credits are spent only when you download finished work or run AI, and every future feature will follow the same rule.</p>
              <p>Recharges start at just $1, which adds 1,000 credits: enough to download ten finished flyers or videos. Credits never expire and there is never a recurring payment, so anyone can use Spyda, at any budget, whenever they need it.</p>
              <p>A download is charged only once its file is ready, and the compressor only when it actually made the file smaller. Prices are set on the server and confirmed in the app before anything is spent.</p>
            </div>
            <div className="rounded-lg border border-white/[0.1] bg-surface p-5">
              <div className="flex items-center justify-between"><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-primary">What credits pay for</p><Wallet className="h-5 w-5 text-primary" /></div>
              <div className="mt-4 divide-y divide-white/[0.07]">
                {creditPrices.map(([what, cost]) => <div key={what} className="flex items-center justify-between gap-3 py-2.5"><span className="text-xs text-muted-foreground">{what}</span><span className={`shrink-0 text-xs font-semibold ${cost === 'Free' ? 'text-primary' : ''}`}>{cost}</span></div>)}
              </div>
              <p className="mt-4 rounded-md bg-primary/[0.06] px-3 py-2 text-xs font-semibold text-primary">Recharge from $1 · $1 = 1,000 credits</p>
            </div>
          </div>
        </WhitepaperChapter>

        <WhitepaperChapter id="reward-loop" number="04" eyebrow="Proof of use" title="Spend credits on real creative work. Accrue SPYDA as proof that you helped build the network.">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div>
              <div className="grid grid-cols-2 gap-2 2xl:grid-cols-4">
                {[
                  [Wallet, 'Fund', 'Recharge from $1'],
                  [Sparkles, 'Create', 'Download and use AI'],
                  [Gauge, 'Record', 'Verify consumed credits'],
                  [Gift, 'Accrue', 'Earn SPYDA allocation'],
                ].map(([Icon, title, copy], index) => {
                  const StepIcon = Icon as typeof Wallet
                  return <div key={String(title)} className="relative rounded-lg border border-white/[0.08] bg-[#0b0d0d] p-4"><IconTile icon={StepIcon} /><p className="mt-5 text-[10px] font-semibold uppercase text-muted-foreground">Step {index + 1}</p><p className="mt-1 text-sm font-semibold">{String(title)}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{String(copy)}</p></div>
                })}
              </div>
              <div className="mt-6 rounded-lg border border-primary/20 bg-primary/[0.045] p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-primary"><CheckCircle2 className="h-4 w-4" /> Reward rule</div>
                <p className="mt-3 font-heading text-2xl font-semibold sm:text-3xl">The earlier you join, the more each 1,000 credits earns</p>
                <div className="mt-4 grid grid-cols-2 gap-1.5 sm:grid-cols-3 2xl:grid-cols-5">
                  {SPYDA_TIERS.map(tier => <div key={tier.rate} className="rounded-md border border-white/[0.08] bg-black/20 px-3 py-2.5"><p className="font-heading text-base font-semibold text-primary">{tier.rate.toLocaleString()} SPYDA</p><p className="mt-0.5 text-[10px] leading-4 text-muted-foreground">{tier.label}</p></div>)}
                </div>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">Each person&apos;s rate is set by their signup number and never changes. Rewards accrue in proportion to the credits spent, so a 100-credit download earns a tenth of the rate, until users have earned 1 billion SPYDA in total.</p>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">Funding a wallet alone does not create a reward. Credits must be consumed by eligible Spyda product actions. Refunded, reversed, promotional, fraudulent, or administratively granted credits may be excluded under the published reward policy.</p>
              </div>
            </div>

            <div className="rounded-lg border border-white/[0.1] bg-surface p-5 sm:p-6">
              <div className="flex items-center justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-primary">Reward simulator</p><h3 className="mt-2 font-heading text-lg font-semibold">See what your usage builds</h3></div><Coins className="h-6 w-6 text-primary" /></div>
              <label className="mt-6 block text-xs font-medium text-muted-foreground" htmlFor="whitepaper-signup-number">Your signup number</label>
              <div className="mt-2 flex h-12 items-center rounded-lg border border-white/[0.1] bg-black/20 px-3 focus-within:border-primary/50"><span className="text-sm font-semibold text-muted-foreground">#</span><input id="whitepaper-signup-number" type="number" min="1" step="1" value={signupNumber} onChange={event => setSignupNumber(event.target.value)} className="min-w-0 flex-1 bg-transparent px-3 font-heading text-lg font-semibold outline-none" /><span className="text-xs text-primary">{simulatedRate.toLocaleString()} / 1,000</span></div>
              <label className="mt-4 block text-xs font-medium text-muted-foreground" htmlFor="whitepaper-credit-spend">Eligible credits spent</label>
              <div className="mt-2 flex h-12 items-center rounded-lg border border-white/[0.1] bg-black/20 px-3 focus-within:border-primary/50"><SpydaTokenIcon className="h-5 w-5" /><input id="whitepaper-credit-spend" type="number" min="0" max="1000000000" step="100" value={creditSpend} onChange={event => setCreditSpend(event.target.value)} className="min-w-0 flex-1 bg-transparent px-3 font-heading text-lg font-semibold outline-none" /><span className="text-xs text-muted-foreground">credits</span></div>
              <div className="my-4 flex justify-center"><ArrowDown className="h-4 w-4 animate-bounce text-primary" /></div>
              <div className="rounded-lg border border-primary/20 bg-primary/[0.055] p-5 text-center"><p className="text-[10px] font-semibold uppercase text-muted-foreground">Pre-launch allocation</p><div className="mt-3 flex items-center justify-center gap-2"><SpydaTokenIcon className="h-8 w-8" /><p className="font-heading text-4xl font-semibold">{earnedSpyda.toLocaleString(undefined, { maximumFractionDigits: 3 })}</p></div><p className="mt-2 text-xs font-semibold text-primary">SPYDA accrued</p></div>
              <p className="mt-4 text-xs leading-5 text-muted-foreground">At this signup number, a 100-credit download earns {spydaFor(100, normalizedRank).toLocaleString(undefined, { maximumFractionDigits: 3 })} SPYDA ({spydaFor(150, normalizedRank).toLocaleString(undefined, { maximumFractionDigits: 3 })} with the compressor), a 20-credit generation {spydaFor(20, normalizedRank).toLocaleString(undefined, { maximumFractionDigits: 3 })}, and a 50-credit motion design {spydaFor(50, normalizedRank).toLocaleString(undefined, { maximumFractionDigits: 3 })}.</p>
            </div>
          </div>
        </WhitepaperChapter>

        <WhitepaperChapter id="billion-mission" number="05" eyebrow="The community trigger" title="The token launches when users have collectively earned one billion SPYDA and readiness gates are complete.">
          <p className="max-w-3xl text-sm leading-7 text-muted-foreground sm:text-base sm:leading-8">The one-billion target is a proof-of-demand milestone. It means the launch is powered by people who used the product, completed creative work, and earned their allocation through activity. It is not a fabricated countdown and it is not permission to launch before the system is secure.</p>
          <div className="mt-8 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="relative flex min-w-[720px] items-start justify-between">
              <div className="absolute left-7 right-7 top-6 h-1 bg-[linear-gradient(90deg,#9dfab0,#75a7ff,#ff8f5c)]" />
              {launchMilestones.map((milestone, index) => (
                <div key={milestone.value} className="relative z-[1] w-28 text-center"><div className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full border-2 bg-[#080a0a] font-heading text-sm font-semibold ${index === launchMilestones.length - 1 ? 'border-[#ff8f5c] text-[#ffb08d] shadow-[0_0_28px_rgba(255,143,92,.25)]' : 'border-primary text-primary'}`}>{milestone.value}</div><p className="mt-3 text-xs font-semibold">{milestone.label}</p></div>
              ))}
            </div>
          </div>
          <div className="mt-8 grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-white/[0.08] bg-surface p-5"><IconTile icon={Users} /><h3 className="mt-4 text-sm font-semibold">User-earned threshold</h3><p className="mt-2 text-xs leading-5 text-muted-foreground">The 1 billion target refers to cumulative eligible SPYDA accrued to user accounts before launch.</p></div>
            <div className="rounded-lg border border-white/[0.08] bg-surface p-5"><IconTile icon={ShieldCheck} /><h3 className="mt-4 text-sm font-semibold">Readiness gates</h3><p className="mt-2 text-xs leading-5 text-muted-foreground">Security audits, legal review, network selection, claim controls, and utility must be ready before activation.</p></div>
            <div className="rounded-lg border border-white/[0.08] bg-surface p-5"><IconTile icon={Gift} /><h3 className="mt-4 text-sm font-semibold">Balance recognition</h3><p className="mt-2 text-xs leading-5 text-muted-foreground">The intended launch design recognizes each eligible recorded SPYDA balance on a one-for-one token allocation basis, subject to final published terms.</p></div>
          </div>
        </WhitepaperChapter>

        <WhitepaperChapter id="token-design" number="06" eyebrow="Token design" title="SPYDA is designed as the creative network's unit of participation, not a promise of free money.">
          <div className="grid gap-8 lg:grid-cols-[1fr_310px]">
            <div>
              <div className="grid gap-3 sm:grid-cols-2">
                {utilityItems.map(([title, copy], index) => (
                  <div key={title} className="rounded-lg border border-white/[0.08] bg-surface p-5 transition-transform hover:-translate-y-0.5"><div className="flex items-center justify-between"><SpydaTokenIcon className="h-6 w-6" /><span className="text-[10px] font-semibold text-muted-foreground">UTILITY 0{index + 1}</span></div><h3 className="mt-5 font-heading text-base font-semibold">{title}</h3><p className="mt-2 text-xs leading-5 text-muted-foreground">{copy}</p></div>
                ))}
              </div>
              <div className="mt-6 space-y-3 text-sm leading-7 text-muted-foreground">
                <p><strong className="text-foreground">Pre-launch status:</strong> Accrued SPYDA is an off-chain, non-transferable reward record until the token-generation and claim process is officially activated.</p>
                <p><strong className="text-foreground">Launch supply:</strong> The 1 billion community threshold is not, by itself, a statement of final maximum supply. Any ecosystem, treasury, liquidity, contributor, or investor allocation must be disclosed with vesting before launch.</p>
                <p><strong className="text-foreground">The Spyda dollar:</strong> This describes SPYDA's intended role as a useful unit inside the creative economy. It does not mean SPYDA is a fiat-backed stablecoin or guaranteed to equal one US dollar.</p>
              </div>
            </div>
            <div className="space-y-3">
              {[['Name', 'Spyda Token'], ['Working symbol', 'SPYDA'], ['Earn rate', '10,000 to 1 per 1,000 credits, by signup order'], ['Launch trigger', '1B user-earned'], ['Pre-launch transfer', 'Disabled'], ['Token withdrawal', 'Locked']].map(([label, value]) => <div key={label} className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-1 py-3"><span className="text-xs text-muted-foreground">{label}</span><span className="text-right text-sm font-semibold">{value}</span></div>)}
            </div>
          </div>
        </WhitepaperChapter>

        <WhitepaperChapter id="architecture" number="07" eyebrow="Infrastructure" title="Web2 makes Spyda easy to use. Web3 makes ownership and settlement portable when the network is ready.">
          <div className="grid gap-px overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.08] lg:grid-cols-3">
            {[
              [Layers3, 'Product layer', 'Web2 experience', 'Accounts, projects, the editors, AI orchestration, QA, credit-only billing with recharges from $1, the marketplace and in-browser media processing stay fast and familiar.'],
              [Cpu, 'Proof layer', 'Usage and reward ledger', 'Eligible credit consumption, reversals, accrual events, balances, and claim eligibility are recorded with auditable event references.'],
              [Globe2, 'Settlement layer', 'Progressive Web3', 'Smart contracts, token claims, external wallets, marketplace settlement, and portable participation activate after readiness gates pass.'],
            ].map(([Icon, label, title, copy]) => {
              const LayerIcon = Icon as typeof Layers3
              return <div key={String(title)} className="bg-[#0b0d0d] p-6"><IconTile icon={LayerIcon} /><p className="mt-6 text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">{String(label)}</p><h3 className="mt-2 font-heading text-lg font-semibold">{String(title)}</h3><p className="mt-3 text-sm leading-6 text-muted-foreground">{String(copy)}</p></div>
            })}
          </div>
          <div className="mt-5 flex items-start gap-3 rounded-lg border border-primary/20 bg-primary/[0.045] p-5"><Network className="mt-0.5 h-5 w-5 shrink-0 text-primary" /><div><p className="text-sm font-semibold">One interface, separate ledgers</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Spyda Credits, fiat balances, and SPYDA allocations appear in one wallet but remain separate assets with different accounting, transfer, withdrawal, and compliance rules.</p></div></div>
        </WhitepaperChapter>

        <WhitepaperChapter id="roadmap" number="08" eyebrow="Roadmap" title="The product earns the right to become a network.">
          <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
            {roadmap.map((item, index) => (
              <div key={item.phase} className="group grid gap-4 py-6 sm:grid-cols-[80px_220px_1fr] sm:items-start"><div className="flex h-9 w-9 items-center justify-center rounded-full border border-primary/30 bg-primary/[0.06] text-xs font-semibold text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">{index + 1}</div><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-primary">{item.phase}</p><h3 className="mt-2 text-sm font-semibold">{item.title}</h3></div><p className="text-sm leading-6 text-muted-foreground">{item.copy}</p></div>
            ))}
          </div>
          <div className="mt-7 flex items-center gap-3 text-sm font-semibold text-primary"><Rocket className="h-5 w-5" /> Launch follows usage, readiness, and trust. It does not follow hype.</div>
        </WhitepaperChapter>

        <WhitepaperChapter id="trust" number="09" eyebrow="Trust and risk" title="A credible reward economy says what is exciting, what is uncertain, and what must still be earned.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              [LockKeyhole, 'No guaranteed value', 'SPYDA accrual is not cash, a refund, interest, investment profit, or a promise that a token will have a particular market price.'],
              [ShieldCheck, 'Security before claims', 'Contracts, reward proofs, claim systems, custody choices, and incident response require independent review before activation.'],
              [Globe2, 'Jurisdiction matters', 'Eligibility, token access, transfers, and withdrawals may differ by country and remain subject to applicable law.'],
              [Target, 'Anti-abuse controls', 'Sybil activity, payment reversals, automated farming, fraud, and manipulated usage may be excluded from rewards.'],
              [Users, 'Transparent changes', 'Material changes to the earn rule, launch threshold, allocation, vesting, or claim process should be published before taking effect.'],
              [Zap, 'Product utility first', 'The strongest foundation for the network is a product people choose because it produces better creative work.'],
            ].map(([Icon, title, copy]) => {
              const TrustIcon = Icon as typeof ShieldCheck
              return <div key={String(title)} className="rounded-lg border border-white/[0.08] bg-surface p-5"><IconTile icon={TrustIcon} /><h3 className="mt-4 text-sm font-semibold">{String(title)}</h3><p className="mt-2 text-xs leading-5 text-muted-foreground">{String(copy)}</p></div>
            })}
          </div>
          <div className="mt-8 rounded-lg border border-[#ff8f5c]/25 bg-[#ff8f5c]/[0.045] p-5 sm:p-6">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#ffad88]">Important disclosure</p>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">This whitepaper describes the intended product and network design. It is not an offer to sell securities, financial advice, a promise of token launch, or a guarantee of value. The final earn policy, token supply, network, claim ratio, eligibility, vesting, utility, and launch terms require technical, economic, security, and legal review and may change before activation.</p>
          </div>
        </WhitepaperChapter>

        <footer className="border-t border-white/[0.08] py-14 text-center sm:py-20">
          <SpydaTokenIcon className="mx-auto h-14 w-14" />
          <p className="mt-6 text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Build with Spyda. Build Spyda.</p>
          <h2 className="mx-auto mt-4 max-w-3xl font-heading text-3xl font-semibold leading-tight sm:text-5xl">A billion tokens earned through a billion moments of creative progress.</h2>
          <p className="mx-auto mt-5 max-w-2xl text-sm leading-7 text-muted-foreground">Better design is the product. Shared participation is the reward. A creator-powered economy is the destination.</p>
          <button type="button" onClick={() => goToChapter(0)} className="spyda-glass mt-8 inline-flex h-10 items-center gap-2 rounded-lg bg-surface px-4 text-sm font-semibold hover:bg-white/[0.06]">Read from the beginning <ArrowDown className="h-4 w-4 rotate-180" /></button>
        </footer>
      </div>
    </article>
  )
}
