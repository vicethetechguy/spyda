import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Clapperboard,
  Coins,
  Download,
  Layers3,
  Sparkles,
  Palette,
  Pause,
  VideoLibrary,
  X,
} from '../components/ui/icons'
import {
  INSTALL_AVAILABLE_EVENT,
  INSTALL_COMPLETED_EVENT,
  clearInstallPrompt,
  getInstallPrompt,
} from '../lib/pwa-install'
import BrandMark from '../components/brand/BrandMark'
import ChristmasGift from '../components/ChristmasGift'
import SpydaCoin from '../components/SpydaCoin'
import SpydaMotionReel from '../components/SpydaMotionReel'
import DotIcon from '../components/landing/DotIcon'
import HowItWorks, { DemoFlyer, Tick, WhoItsFor } from '../components/landing/HowItWorks'
import IdeaPit from '../components/landing/IdeaPit'
import LandingHeader, { Go, MENUS } from '../components/landing/LandingHeader'
import LightRing from '../components/landing/LightRing'
import { Kicker, Title, useReveal } from '../components/landing/reveal'
import { SecureImage } from '../components/secure/SecureMedia'
import { isFreePeriod } from '../lib/free-period'
import { saveLandingIdea } from '../lib/landing-idea'

/* ── Hero: a headline inside a ring of light that you scroll through ── */

const CHANGES = ['only what you need', 'the headline', 'the photo', 'the colours', 'the price', 'the language']

/** The last words of the headline, changing every few seconds. */
function ChangingWords() {
  const [index, setIndex] = useState(0)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setInterval(() => { if (!document.hidden) setIndex(value => (value + 1) % CHANGES.length) }, 2800)
    return () => window.clearInterval(timer)
  }, [])
  return <span key={index} className={`inline-block ${index ? 'lp-word' : ''}`}>{CHANGES[index]}</span>
}

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return <>{now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}<br />{now.toLocaleTimeString('en-GB')}</>
}

const CORNER = 'absolute text-[10.5px] font-medium uppercase leading-[1.5] tracking-[0.14em] tabular-nums text-white/80 [text-shadow:0_0_10px_rgba(0,0,0,0.9)]'
const BUTTON = 'inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[7px] bg-primary px-6 text-[14px] font-semibold tracking-tight text-primary-foreground transition-[filter,transform] duration-200 hover:brightness-110 active:scale-[0.98]'
const SOFT_BUTTON = 'lp-soft-button inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[7px] px-6 text-[14px] font-semibold tracking-tight text-white transition-transform duration-200 active:scale-[0.98]'

function Hero() {
  const gone = useRef(0)
  const pin = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const onScroll = () => {
      const value = Math.max(0, Math.min(1, window.scrollY / (window.innerHeight * 0.8)))
      gone.current = value
      pin.current?.style.setProperty('--gone', value.toFixed(3))
      pin.current?.toggleAttribute('data-past', value > 0.42)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return (
    <section className="lp-stage-track relative">
      <div ref={pin} className="lp-stage-pin sticky top-0 h-[100svh] min-h-[600px] overflow-hidden">
        <LightRing gone={gone} />
        <div aria-hidden="true" className="lp-hero-text pointer-events-none absolute inset-0 hidden md:block">
          <p className={`${CORNER} left-10 top-28`}>Flyers / Motion / Video<br />Canvas / Templates / Spyda AI</p>
          <p className={`${CORNER} right-10 top-28 text-right`}><Clock /></p>
          <p className={`${CORNER} bottom-9 left-10`}>Scroll to enter</p>
          <p className={`${CORNER} bottom-9 right-10 text-right`}>Your original stays untouched</p>
        </div>
        <div className="lp-hero-text relative z-10 flex h-full flex-col items-center justify-center px-5 pt-6 text-center">
          <div className="mb-7 flex items-center gap-2.5 md:mb-8">
            <BrandMark size={44} animated />
            <span className="text-[30px] font-semibold tracking-[-0.04em] text-white">Spyda</span>
          </div>
          <h1 className="text-[min(6.9vw,40px)] font-medium leading-[1.1] tracking-[-0.04em] text-white md:text-[clamp(31px,4.5vw,54px)]">
            <span className="sr-only">Keep the design you like. Change only what you need.</span>
            <span aria-hidden="true" className="lp-focus-in block" style={{ animationDelay: '0.25s' }}>Keep the design you like.</span>
            <span aria-hidden="true" className="lp-focus-in block whitespace-nowrap text-primary" style={{ animationDelay: '0.4s' }}>Change <ChangingWords /></span>
          </h1>
          <p className="lp-focus-in mt-5 max-w-[330px] text-balance text-[14.5px] leading-[1.55] text-white/70 md:max-w-[480px] md:text-[16px]" style={{ animationDelay: '0.6s' }}>
            Import a design, say what to change, and Spyda makes it yours. {isFreePeriod() ? 'Until January 31, downloads and AI are free too.' : 'Free to use: pay only when you download.'}
          </p>
          <div className="lp-focus-in mt-7" style={{ animationDelay: '0.75s' }}><Link to="/auth" className={BUTTON}>Start designing free</Link></div>
        </div>
      </div>
    </section>
  )
}

/* ── Sections ── */

const MADE_FOR = ['Social media flyers', 'Campaign posters', 'Product launches', 'Event promotions', 'App announcements', 'Motion videos', 'Client revisions']

const TOOLS = [
  { icon: Sparkles, name: 'Spyda AI', copy: 'Type or talk in plain words. The cost shows before anything runs.' },
  { icon: Layers3, name: 'Magic Layers', copy: 'Split a flat flyer into live layers and edit each one.' },
  { icon: Clapperboard, name: 'Motion', copy: 'Claude Opus 5.6 animates any design for posts, stories and reels.' },
  { icon: VideoLibrary, name: 'Video editor', copy: 'Cut, colour, add music, titles and effects, then export MP4.' },
  { icon: Palette, name: 'Brand constants', copy: 'Your fonts, colours and logo on every version you make.' },
  { icon: Download, name: 'Small downloads', copy: 'Files up to 90% smaller that look the same.' },
]

/** A small picture of the video editor: the playhead crosses real-looking tracks. */
function EditorPicture() {
  return (
    <div className="lp-panel flex h-full flex-col p-4">
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-[8px]">
        <SecureImage src="/assets/spyda-sample-12.jpeg" alt="" className="h-full w-full object-cover object-[50%_35%]" />
        <span className="absolute bottom-2 left-2 grid h-7 w-7 place-items-center rounded-full bg-primary text-primary-foreground"><Pause className="h-3 w-3" /></span>
      </div>
      <div className="relative mt-3 space-y-1.5">
        <div className="flex h-7 gap-1">{['12', '01', '05'].map((id, i) => <span key={id} className="overflow-hidden rounded-[5px]" style={{ flex: [3, 2, 2.4][i] }}><SecureImage src={`/assets/spyda-sample-${id}.jpeg`} alt="" className="h-full w-full object-cover object-[50%_30%]" /></span>)}</div>
        <div className="flex h-4 gap-1"><span className="ml-[12%] w-[34%] rounded-[4px] bg-[#ffc46b]/70" /><span className="ml-[10%] w-[26%] rounded-[4px] bg-[#7cc7ff]/70" /></div>
        <div className="h-4 rounded-[4px] bg-primary/40" />
        <span className="lp-playhead absolute -top-1 bottom-0 w-0.5 rounded bg-white" />
      </div>
    </div>
  )
}

const WORK = [
  { tags: 'Posts / Stories / Reels', title: 'Your flyer, now in motion', copy: 'Describe the feel and it moves in your colours and words. Ask for changes the same way.', link: 'Animate a design', to: '/motion', picture: <div className="h-full bg-black"><SpydaMotionReel /></div> },
  { tags: 'Text / Photo / Logo', title: 'Every layer, live again', copy: 'Turn a finished flyer back into parts you can move, restyle and rewrite.', link: 'Open Design Studio', to: '/canvas', picture: <div className="lp-panel relative grid h-full place-items-center"><div className="relative aspect-square w-[min(84%,235px)]"><DemoFlyer yours /><span className="lp-pick absolute left-[7%] top-[16%] h-[40%] w-[59%] rounded-[3px]" /><span className="lp-pick lp-pick--b absolute left-[44%] top-[42%] h-[50%] w-[54%] rounded-[3px]" /></div></div> },
  { tags: 'Cut / Colour / Sound', title: 'A full video editor inside', copy: 'Trim clips, drop in effects, add titles and a voice-over, and export with sound.', link: 'Open the video editor', to: '/video', picture: <EditorPicture /> },
]

const SAMPLES = Array.from({ length: 12 }, (_, i) => `/assets/spyda-sample-${String(i + 1).padStart(2, '0')}.jpeg`)
const IDEAS = ['Grand opening flyer', 'Birthday invite', 'Church programme', 'New menu', 'Product launch', 'Sale poster', 'Event countdown', 'App announcement', 'Hiring post', 'Story animation']

const PRICES = [
  { name: 'Spyda', price: 'Free', detail: 'Always. No subscription.', features: ['Spyda AI chat and voice', 'Canvas editor and Magic Layers', 'Video editor with effects and transitions', 'Templates and the marketplace'], cta: 'Start free' },
  { name: 'Recharge', price: 'From $1', detail: '$1 = 1,000 Spyda credits', features: ['Recharge any amount from $1', 'Credits never expire', 'No recurring payment, ever', 'Paid securely through Paystack'], cta: 'Recharge', featured: true },
  { name: 'Downloads', price: '100 credits', detail: 'per flyer or video', features: ['Compressor: +50 credits', 'Up to 90% smaller, same quality', 'Pay once: download it again free', 'Eligible spend accrues SPYDA'], cta: 'Start designing' },
  { name: 'AI work', price: 'From 5 credits', detail: 'per generation', features: ['20 credits: Qwen 3.8 27B + GPT-Image 2.6', '30 credits: GPT-6.2 Sol', '60 credits: GPT-6.3 Astra', '1,500 credits: a motion video by Claude Opus 5.6', '5 credits with your own API key'], cta: 'Try Spyda AI' },
]

const QUESTIONS: ReadonlyArray<readonly [string, string]> = [
  ['What does Spyda actually do?', 'It turns a design you like into your own. Import a flyer, say what to change by typing or talking, and Spyda makes your version while keeping the look. You can animate it with Claude Opus 5.6 or edit every layer by hand.'],
  ['Is Spyda free?', 'Yes, and it always will be: no subscription, now or later. You spend Spyda credits only to download your work or run AI. A $1 recharge adds 1,000 credits.'],
  ['What does a download cost?', '100 credits for a flyer, animation or video. The compressor adds 50 and makes the file up to 90% smaller at the same quality; if it cannot shrink the file, it is free. Credits are taken only once your file is ready, and downloading the same project again is free on all your devices.'],
  ['Can I edit designs and videos by hand?', 'Yes. Canvas mode splits a flat flyer into live text, subject, logos and background for you to edit, and the video studio cuts, colours and mixes clips into an MP4 with sound.'],
  ['How do SPYDA rewards work?', 'You earn SPYDA as you spend credits on downloads and AI. The rate depends on when you joined: the first 1,000 users earn 10,000 SPYDA per 1,000 credits, and later users earn less, down to 1. Adding money to your wallet alone earns nothing.'],
  ['Is SPYDA the same as cash?', 'No. Before launch, SPYDA is a non-transferable reward record, not cash, a refund or a promise of a market price. The token launches when users have earned 1 billion SPYDA together and security and legal checks are done.'],
]

function Questions() {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <section id="faq" className="lp-wrap grid scroll-mt-16 gap-8 py-16 md:grid-cols-[0.8fr_1.2fr] md:gap-16 md:py-24">
      <Title>{"Everything you're wondering about Spyda"}</Title>
      <div>
        {QUESTIONS.map(([question, answer], index) => {
          const on = open === index
          return (
            <div key={question} data-reveal className="border-b border-white/10">
              <h3><button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : index)} className="flex w-full items-center justify-between gap-5 py-5 text-left text-[16.5px] font-medium tracking-[-0.015em] text-white md:text-[18px]">{question}<span aria-hidden="true" className={`lp-plus ${on ? 'is-open' : ''}`} /></button></h3>
              <div aria-hidden={!on} className={`lp-fold ${on ? 'is-open' : ''}`}><div className="min-h-0 overflow-hidden"><p className="max-w-[620px] pb-6 text-[14px] leading-[1.65] text-white/[0.65]">{answer}</p></div></div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** Type an idea or tap one; it is waiting in Spyda AI after signing in. */
function IdeaBox() {
  const navigate = useNavigate()
  const [idea, setIdea] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const pick = useCallback((value: string) => { setIdea(`${/^[aeiou]/i.test(value) ? 'Make an' : 'Make a'} ${value.toLowerCase()}`); input.current?.focus({ preventScroll: true }) }, [])
  return (
    <section className="px-3 py-10 md:px-10">
      <div data-reveal className="lp-frame mx-auto max-w-[1160px] overflow-hidden rounded-[12px] px-5 pt-14 md:px-14 md:pt-20">
        <h2 className="mx-auto max-w-[640px] text-balance text-center text-[clamp(27px,3.8vw,42px)] font-medium leading-[1.1] tracking-[-0.035em] text-white">What do you want to make today?</h2>
        <form onSubmit={event => { event.preventDefault(); saveLandingIdea(idea); navigate('/auth') }} className="mx-auto mt-8 flex h-[52px] max-w-[520px] items-center gap-3 rounded-[9px] bg-background pl-4 pr-1.5 transition-shadow focus-within:shadow-[0_0_0_2px_hsl(var(--primary)/0.6)]">
          <img src="/assets/spyda-logo.png" alt="" className="h-5 w-5 object-contain" />
          <input ref={input} value={idea} onChange={event => setIdea(event.target.value)} aria-label="What do you want to make?" placeholder="A flyer for my shop opening" enterKeyHint="go" className="min-w-0 flex-1 bg-transparent text-[16px] font-medium text-white outline-none placeholder:text-white/[0.55] md:text-[14px]" />
          <button type="submit" aria-label="Start with this idea" className="grid h-10 w-10 shrink-0 place-items-center rounded-[6px] bg-white text-black transition-opacity hover:opacity-90"><ArrowRight className="h-4 w-4" /></button>
        </form>
        <div className="mt-8 pb-1"><IdeaPit ideas={IDEAS} onPick={pick} /></div>
      </div>
    </section>
  )
}

export default function Landing() {
  const [installPrompt, setInstallPrompt] = useState(getInstallPrompt)
  const [installHint, setInstallHint] = useState<string | null>(null)
  const [isInstalled, setIsInstalled] = useState(false)

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
    setIsInstalled(standalone)

    // The prompt event is captured at app boot (see lib/pwa-install), so it is
    // available even when Chrome fired it while the splash screen was showing.
    const syncPrompt = () => setInstallPrompt(getInstallPrompt())
    const markInstalled = () => {
      setInstallPrompt(null)
      setInstallHint(null)
      setIsInstalled(true)
    }

    window.addEventListener(INSTALL_AVAILABLE_EVENT, syncPrompt)
    window.addEventListener(INSTALL_COMPLETED_EVENT, markInstalled)
    return () => {
      window.removeEventListener(INSTALL_AVAILABLE_EVENT, syncPrompt)
      window.removeEventListener(INSTALL_COMPLETED_EVENT, markInstalled)
    }
  }, [])

  const handleInstall = async () => {
    if (installPrompt) {
      try {
        await installPrompt.prompt()
        await installPrompt.userChoice
        setInstallPrompt(null)
        clearInstallPrompt()
        return
      } catch {
        setInstallPrompt(null)
        clearInstallPrompt()
      }
    }

    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    setInstallHint(isIos
      ? 'In Safari, tap the Share button, choose Add to Home Screen, then confirm Add.'
      : 'Open your browser menu and choose Install app or Add to Home screen. In Chrome, you may also see an install icon beside the address bar.')
  }

  const install = isInstalled ? null : () => void handleInstall()
  useReveal()

  return (
    <div className="lp min-h-screen overflow-x-clip bg-background font-sans text-white selection:bg-primary/30">
      <LandingHeader onInstall={install} />
      <main>
        <Hero />
        <HowItWorks />

        <div className="lp-wrap pb-10 md:pb-14">
          <p className="mb-6 text-center text-[10.5px] font-medium uppercase tracking-[0.14em] text-white/50">Made for the work already on your desk</p>
          <div className="partners-marquee">
            {[0, 1].map(loop => (
              <div key={loop} aria-hidden={loop > 0} className="partners-marquee__track">
                {MADE_FOR.map(label => <span key={label} className="whitespace-nowrap text-[20px] font-semibold tracking-[-0.03em] text-white/70 md:text-[23px]">{label}</span>)}
              </div>
            ))}
          </div>
        </div>

        <WhoItsFor Link={Link} />

        <section id="features" className="lp-wrap scroll-mt-16 py-20 md:py-28">
          <Title>Every tool your design needs</Title>
          <div className="mt-8 grid items-center gap-10 md:mt-12 md:grid-cols-[1.05fr_0.95fr] md:gap-16">
            <div className="grid grid-cols-3 gap-4 md:gap-8">
              {TOOLS.map((tool, index) => <DotIcon key={tool.name} icon={tool.icon} className={['', 'translate-y-6', '-translate-y-2', 'translate-y-2', 'translate-y-10', 'translate-y-1'][index]} />)}
            </div>
            <dl className="grid gap-x-8 gap-y-7 pt-6 sm:grid-cols-2 md:pt-0">
              {TOOLS.map(tool => (
                <div key={tool.name} data-reveal>
                  <dt className="text-[17px] font-medium tracking-[-0.02em] text-white">{tool.name}</dt>
                  <dd className="mt-1.5 text-[13.5px] leading-[1.6] text-white/[0.65]">{tool.copy}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="work" className="lp-wrap scroll-mt-16 py-20 md:py-28">
          <Title className="text-center">Built around the design, not the blank page</Title>
          <div className="mt-10 grid gap-10 md:mt-14 md:grid-cols-3 md:gap-5">
            {WORK.map(item => (
              <article key={item.title} data-reveal>
                <div aria-hidden="true" className="h-[280px] overflow-hidden rounded-[10px]">{item.picture}</div>
                <p className="mt-4 text-[10.5px] font-medium uppercase tracking-[0.14em] text-white/50">{item.tags}</p>
                <h3 className="mt-2 text-[18px] font-medium tracking-[-0.02em] text-white">{item.title}</h3>
                <p className="mt-1.5 text-[13.5px] leading-[1.55] text-white/[0.65]">{item.copy}</p>
                <Link to={item.to} className="lp-more mt-4">{item.link} <span aria-hidden="true">→</span></Link>
              </article>
            ))}
          </div>
        </section>

        <section id="samples" className="scroll-mt-16 overflow-hidden py-14 md:py-20">
          <div className="lp-wrap text-center"><Kicker>Examples</Kicker><Title>Start from work this detailed</Title></div>
          <div className="mt-10 flex w-max gap-4 animate-marquee md:mt-14">
            {[...SAMPLES, ...SAMPLES].map((source, index) => <SecureImage key={`${source}-${index}`} src={source} alt={index < SAMPLES.length ? 'Flyer example' : ''} className="aspect-[4/5] w-[200px] rounded-[10px] object-cover sm:w-[250px]" />)}
          </div>
        </section>

        <section id="economy" className="lp-wrap scroll-mt-16 py-20 md:py-28">
          <div className="grid items-center gap-12 md:grid-cols-[1.1fr_0.9fr] md:gap-16">
            <div>
              <Kicker>Spyda Token</Kicker>
              <Title>Your design budget earns something back</Title>
              <p data-reveal className="mt-5 max-w-[480px] text-[15px] leading-[1.6] text-white/[0.65]">Credits you use on Spyda earn SPYDA rewards. The earlier you join, the more each credit earns.</p>
              <div data-reveal className="lp-panel mt-7 max-w-[480px] rounded-[10px] p-6">
                <p className="flex items-center gap-2 text-[12px] font-semibold text-primary"><Coins className="h-4 w-4" /> Early-adopter rate</p>
                <p className="mt-3 text-[34px] font-medium leading-none tracking-[-0.04em] text-white">10,000 SPYDA</p>
                <p className="mt-2.5 text-[13.5px] text-white/[0.65]">for every 1,000 credits used by the first 1,000 users.</p>
              </div>
              <ol className="mt-7 grid gap-5 sm:grid-cols-3">
                {[['Create', 'Use credits on real design work.'], ['Accrue', 'Rewards follow credits used, not deposits.'], ['Launch', 'When users earn 1 billion SPYDA together.']].map(([title, copy]) => (
                  <li key={title} data-reveal><h3 className="text-[15px] font-medium text-white">{title}</h3><p className="mt-1 text-[12.5px] leading-[1.55] text-white/60">{copy}</p></li>
                ))}
              </ol>
              <div data-reveal className="mt-8 flex flex-wrap gap-3"><Link to="/auth" className={BUTTON}>Start earning</Link><Link to="/auth" className={SOFT_BUTTON}>Read the whitepaper</Link></div>
              <p className="mt-6 max-w-[520px] text-[11.5px] leading-[1.6] text-white/50">Pre-launch SPYDA is a non-transferable reward record, not cash or a guaranteed value. Launch also needs security and legal readiness.</p>
            </div>
            <SpydaCoin />
          </div>
        </section>

        <section id="pricing" className="lp-wrap scroll-mt-16 py-20 md:py-28">
          <div className="text-center">
            <Kicker>Pricing</Kicker>
            <Title>Free to use. Pay only when you download</Title>
            <p data-reveal className="mx-auto mt-5 max-w-[460px] text-balance text-[15px] leading-[1.6] text-white/[0.65]">No subscription, ever. Credits only for downloads and AI, from $1.</p>
            <ChristmasGift className="mx-auto mt-7 max-w-xl" />
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 md:mt-14 xl:grid-cols-4">
            {PRICES.map(item => (
              <article key={item.name} data-reveal aria-label={`${item.name} pricing`} className={`flex flex-col rounded-[10px] p-6 ${item.featured ? 'lp-frame' : 'lp-panel'}`}>
                <h3 className="text-[15px] font-medium text-white/80">{item.name}</h3>
                <p className="mt-4 text-[30px] font-medium leading-none tracking-[-0.04em] text-white">{item.price}</p>
                <p className="mt-2 text-[12.5px] font-medium text-primary">{item.detail}</p>
                <ul className="mb-7 mt-6 flex-1 space-y-2.5">{item.features.map(feature => <Tick key={feature}>{feature}</Tick>)}</ul>
                <Link to="/auth" className={item.featured ? BUTTON : SOFT_BUTTON}>{item.cta}</Link>
              </article>
            ))}
          </div>
          <p className="mt-6 text-center text-[12px] text-white/50">Payments are handled securely through Paystack.</p>
        </section>

        <IdeaBox />
        <Questions />

        <section className="relative overflow-hidden px-5 pb-24 pt-12 text-center md:pb-36 md:pt-16">
          <div className="lp-mark-glow relative mx-auto grid h-44 w-44 place-items-center md:h-60 md:w-60"><BrandMark size={150} label="Spyda" /></div>
          <h2 data-reveal className="mx-auto max-w-[820px] text-[clamp(35px,5.4vw,62px)] font-medium leading-[1.04] tracking-[-0.045em] text-white">Stop rebuilding good designs from zero</h2>
          <p data-reveal className="mx-auto mt-5 max-w-[400px] text-balance text-[15px] leading-[1.6] text-white/[0.65]">Bring the reference, choose the changes, keep the look.</p>
          <div data-reveal className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link to="/auth" className={BUTTON}>Start designing free</Link>
            {install ? <button type="button" onClick={install} className={SOFT_BUTTON}><Download className="h-4 w-4" /> Install the app</button> : null}
          </div>
        </section>
      </main>

      {installHint && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center" role="presentation" onClick={() => setInstallHint(null)}>
          <div className="w-full max-w-md rounded-[12px] lp-window p-6 shadow-[0_24px_80px_rgba(0,0,0,0.55)]" role="dialog" aria-modal="true" aria-labelledby="install-spyda-title" onClick={event => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <img src="/assets/spyda-icon-192.png" alt="" className="h-11 w-11 object-contain" />
                <div>
                  <h2 id="install-spyda-title" className="text-base font-semibold">Install Spyda</h2>
                  <p className="mt-0.5 text-xs text-primary">Open as a full-screen app</p>
                </div>
              </div>
              <button type="button" onClick={() => setInstallHint(null)} aria-label="Close install instructions" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-white/[0.05] hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-5 text-sm leading-6 text-muted-foreground">{installHint}</p>
            <button type="button" onClick={() => setInstallHint(null)} className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-[7px] bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90">Got it</button>
          </div>
        </div>
      )}

      <footer className="lp-wrap pb-8 pt-10">
        <div className="grid gap-10 md:grid-cols-[1.1fr_2.4fr]">
          <div className="flex items-start gap-4">
            <img src="/assets/spyda-logo.png" alt="" loading="lazy" className="h-9 w-9 object-contain" />
            <p className="max-w-[190px] text-[15px] font-medium leading-[1.35] text-white">Keep the design you like, change what you need</p>
          </div>
          <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
            {[...MENUS, { label: 'Start', items: [{ label: 'Pricing', to: '#pricing' }, { label: 'Sign in', to: '/auth' }, { label: 'Create an account', to: '/auth' }] }].map(group => (
              <div key={group.label}>
                <h3 className="mb-3.5 text-[13.5px] font-semibold text-white">{group.label}</h3>
                <ul className="grid gap-2.5">{group.items.map(item => <li key={item.label}><Go to={item.to} className="text-[13.5px] text-white/60 transition-colors hover:text-white">{item.label}</Go></li>)}</ul>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-16 flex flex-wrap items-center justify-between gap-4 text-[12.5px] text-white/60 md:mt-24">
          <p>Spyda &copy; 2026</p>
          <p className="flex items-center gap-2">Built by <img src="/assets/vigency-logo-footer.png" alt="Vigency" className="h-6 w-auto" /></p>
        </div>
      </footer>
    </div>
  )
}
