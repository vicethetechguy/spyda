import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Check, Clapperboard, Download, Image as ImageIcon, Layers3, Palette, Type } from '../ui/icons'
import { SecureImage } from '../secure/SecureMedia'
import { Kicker, Title } from './reveal'

const STEPS = [
  { title: 'Bring a design you like', copy: 'Drop in a flyer, a screenshot or a PDF. Spyda finds the headline, the photo, the logo and the colours.' },
  { title: 'Say what to change', copy: 'Type it, or tap the mic and talk. You see the cost before anything runs.' },
  { title: 'Get your version', copy: 'Same layout, same feel, your words and your brand. Your original stays untouched.' },
  { title: 'Fine-tune every layer', copy: 'Move, restyle and rewrite each part by hand, animate it, or cut it into a video.' },
] as const

/** The demo flyer; `yours` lays the changed words over the originals. */
export function DemoFlyer({ yours = false, className = '' }: { yours?: boolean; className?: string }) {
  return (
    <div className={`@container relative aspect-square overflow-hidden rounded-[8px] [container-type:inline-size] ${className}`}>
      <SecureImage src="/assets/spyda-sample-08.jpeg" alt="" className="h-full w-full object-cover" />
      {yours ? (
        <div className="lp-swap absolute left-[8%] top-[17%] h-[38%] w-[57%] bg-[#002e21] pl-[2.5%] text-left font-heading">
          <p className="text-[2.7cqw] font-medium tracking-[0.16em] text-white">This Saturday</p>
          <p className="mt-[1.4cqw] text-[8.4cqw] font-bold leading-[0.96] tracking-[-0.05em] text-[#a8f000]"><span className="text-white">Grand</span><br />opening day</p>
          <p className="mt-[3cqw] inline-block bg-[#a8f000] px-[2cqw] py-[1.1cqw] text-[3.1cqw] font-bold text-[#002e21]">yourshop.com</p>
        </div>
      ) : null}
    </div>
  )
}

function Row({ icon: Icon, name, note, delay }: { icon: React.ElementType; name: string; note: string; delay: number }) {
  return (
    <div className="lp-row flex items-center gap-2.5 rounded-[6px] bg-white/[0.06] px-3 py-2.5" style={{ animationDelay: `${delay}ms` }}>
      <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
      <span className="text-[12px] font-semibold text-white">{name}</span>
      <span className="ml-auto text-[11px] text-white/55">{note}</span>
    </div>
  )
}

function Chip({ children, live = false }: { children: ReactNode; live?: boolean }) {
  return <span className="inline-flex items-center gap-2 rounded-[5px] bg-white/[0.08] px-2.5 py-1.5 text-[11px] font-semibold text-white">{live ? <span className="lp-live h-1.5 w-1.5 rounded-full bg-primary" /> : null}{children}</span>
}

const SCENES: ReactNode[] = [
  <>
    <div className="flex items-center justify-between"><Chip>Your reference</Chip><span className="text-[11px] text-white/55">flyer.jpg</span></div>
    <div className="mt-4 grid grid-cols-[1fr_1.05fr] items-center gap-3">
      <DemoFlyer className="lp-row" />
      <div className="space-y-2">
        <Row icon={Type} name="Headline" note="Found" delay={250} />
        <Row icon={ImageIcon} name="Photo" note="Found" delay={400} />
        <Row icon={Layers3} name="Logo" note="Found" delay={550} />
        <Row icon={Palette} name="Colours" note="4" delay={700} />
      </div>
    </div>
  </>,
  <>
    <div className="flex items-center justify-between"><Chip live>Listening</Chip><span className="text-[11px] text-white/55">Spyda AI</span></div>
    <div className="my-6 flex h-14 items-center justify-center gap-[3px]">
      {Array.from({ length: 42 }, (_, i) => <span key={i} className="lp-voice w-[3px] rounded-full bg-white" style={{ height: `${18 + Math.abs(Math.sin(i * 0.62) * Math.cos(i * 0.21)) * 82}%`, animationDelay: `${-(i % 9) * 0.13}s` }} />)}
    </div>
    <p className="lp-row text-center text-[12.5px] leading-5 text-white/85" style={{ animationDelay: '200ms' }}>“Change the headline to Grand opening day, this Saturday.”</p>
    <div className="mt-5 space-y-2">
      <Row icon={Type} name="Headline" note="Change" delay={450} />
      <Row icon={ImageIcon} name="Photo" note="Keep" delay={600} />
      <Row icon={Layers3} name="Layout" note="Keep" delay={750} />
    </div>
  </>,
  <>
    <div className="flex items-center justify-between"><Chip>Your version</Chip><span className="text-[11px] text-white/55">Ready</span></div>
    <DemoFlyer yours className="mx-auto mt-4 w-[78%]" />
    <div className="mt-4 flex justify-center gap-2">
      <span className="lp-row inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-primary px-3 text-[11px] font-semibold text-primary-foreground" style={{ animationDelay: '900ms' }}><Download className="h-3 w-3" /> Download</span>
      <span className="lp-row inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-white/[0.08] px-3 text-[11px] font-semibold text-white" style={{ animationDelay: '1020ms' }}><Clapperboard className="h-3 w-3" /> Animate</span>
    </div>
  </>,
  <>
    <div className="flex items-center justify-between"><Chip>Canvas</Chip><span className="text-[11px] text-white/55">4 layers</span></div>
    <div className="relative mx-auto mt-4 w-[78%]">
      <DemoFlyer yours />
      <span className="lp-pick absolute left-[7%] top-[16%] h-[40%] w-[59%] rounded-[3px]" />
      <span className="lp-pick lp-pick--b absolute left-[44%] top-[42%] h-[50%] w-[54%] rounded-[3px]" />
      <span className="lp-row absolute left-[7%] top-[5%] rounded-[5px] bg-primary px-2 py-1 text-[10px] font-semibold text-primary-foreground" style={{ animationDelay: '300ms' }}>Text layer</span>
    </div>
    <div className="mt-4 flex items-center justify-between rounded-[6px] bg-white/[0.06] px-3 py-2">
      <span className="flex gap-1.5">{['#a8f000', '#ffffff', '#002e21', '#ff8a3d'].map(hex => <span key={hex} className="h-5 w-5 rounded-full" style={{ background: hex }} />)}</span>
      <span className="text-[11px] font-semibold text-white">Space Grotesk · Bold</span>
    </div>
  </>,
]

/** Four steps that play by themselves while on screen; tap one to go there. */
export default function HowItWorks() {
  const [step, setStep] = useState(0)
  const [visible, setVisible] = useState(false)
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!host.current || typeof IntersectionObserver === 'undefined') return
    const watch = new IntersectionObserver(entries => setVisible(entries[entries.length - 1].isIntersecting), { threshold: 0.25 })
    watch.observe(host.current)
    return () => watch.disconnect()
  }, [])

  return (
    <section id="how" className="lp-wrap relative z-10 scroll-mt-16 pb-20 pt-10 md:pb-28">
      <div className="text-center"><Kicker>How it works</Kicker><Title>Your design, without starting over</Title></div>
      <div ref={host} className="mt-10 grid items-center gap-8 md:mt-14 md:grid-cols-[0.82fr_1.18fr] md:gap-14">
        <ol data-reveal className="order-2 md:order-1">
          {STEPS.map((item, index) => {
            const on = step === index
            return (
              <li key={item.title} className="relative flex gap-4 pb-7 last:pb-0 md:gap-5">
                {index < STEPS.length - 1 ? <span aria-hidden="true" className="absolute bottom-0 left-[13px] top-7 w-px bg-white/[0.12]" /> : null}
                {on ? <span key={step} aria-hidden="true" onAnimationEnd={() => setStep(current => (current + 1) % STEPS.length)} className={`lp-step-fill absolute left-[13px] top-7 w-px bg-primary ${index < STEPS.length - 1 ? 'bottom-0' : 'h-10 opacity-0'}`} style={{ animationPlayState: visible ? 'running' : 'paused' }} /> : null}
                <span aria-hidden="true" className={`relative grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold tabular-nums transition-colors duration-500 ${on ? 'bg-primary text-primary-foreground' : 'bg-[#232827] text-white/65'}`}>{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <button type="button" aria-expanded={on} onClick={() => setStep(index)} className={`w-full py-0.5 text-left text-[18px] font-medium tracking-[-0.02em] transition-colors duration-500 md:text-[20px] ${on ? 'text-white' : 'text-white/50 hover:text-white/80'}`}>{item.title}</button>
                  <div aria-hidden={!on} className={`lp-fold ${on ? 'is-open' : ''}`}><p className="min-h-0 overflow-hidden text-[14px] leading-[1.6] text-white/[0.65] md:max-w-[380px]"><span className="block pt-2">{item.copy}</span></p></div>
                </div>
              </li>
            )
          })}
        </ol>
        <div data-reveal className="order-1 md:order-2">
          <div aria-hidden="true" className="lp-panel relative grid min-h-[430px] place-items-center overflow-hidden rounded-[10px] p-4 md:min-h-[480px]">
            {SCENES.map((scene, index) => (
              <div key={index} className={`lp-scene col-start-1 row-start-1 w-full max-w-[390px] ${step === index ? 'is-on' : ''}`}><div className="lp-window p-4">{scene}</div></div>
            ))}
          </div>
          <p className="mt-4 text-right text-[10.5px] font-medium uppercase tracking-[0.14em] tabular-nums text-white/50">Step 0{step + 1} / 0{STEPS.length}</p>
        </div>
      </div>
    </section>
  )
}

const PEOPLE = [
  { name: 'Social media managers', copy: 'Keep the feed full. Turn one strong post into a week of posts, each in the right size.', link: 'Open Spyda AI', to: '/workspace', prompt: 'Turn this into five posts for next week', flyers: ['02', '08', '11'] },
  { name: 'Small businesses', copy: 'Look like you hired a designer. Start from a flyer you admire and put your own name, price and photo on it.', link: 'Start a design', to: '/canvas', prompt: 'Use my logo and change the price to ₦5,000', flyers: ['10', '07', '09'] },
  { name: 'Designers', copy: 'Skip the rebuild. Split a flat flyer into live layers and spend your time on the part that matters.', link: 'Open Design Studio', to: '/canvas', prompt: 'Split this flyer into layers I can edit', flyers: ['04', '03', '06'] },
  { name: 'Video creators', copy: 'Make flyers move, then cut, caption and colour your clips in the same place.', link: 'Open the video editor', to: '/video', prompt: 'Animate this for a 9:16 story, 8 seconds', flyers: ['01', '12', '05'] },
] as const

function Typed({ text, run }: { text: string; run: boolean }) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!run) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setCount(text.length); return }
    const timer = window.setInterval(() => setCount(value => { if (value >= text.length) window.clearInterval(timer); return Math.min(text.length, value + 1) }), 42)
    return () => window.clearInterval(timer)
  }, [text, run])
  return <>{text.slice(0, count)}{count < text.length ? <span className="lp-live ml-px inline-block h-[1em] w-px translate-y-[2px] bg-primary" /> : null}</>
}

export function WhoItsFor({ Link }: { Link: React.ElementType }) {
  const [who, setWho] = useState(0)
  const [seen, setSeen] = useState(false)
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!host.current || typeof IntersectionObserver === 'undefined') { setSeen(true); return }
    const watch = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { setSeen(true); watch.disconnect() } }, { threshold: 0.3 })
    watch.observe(host.current)
    return () => watch.disconnect()
  }, [])
  const person = PEOPLE[who]
  return (
    <section id="who" className="lp-wrap scroll-mt-16 py-20 md:py-28">
      <div className="text-center"><Kicker>Who it&apos;s for</Kicker><Title>A place for everyone who posts</Title></div>
      <div ref={host} className="mt-10 grid gap-4 md:mt-14 md:grid-cols-[0.72fr_1.28fr] md:gap-8">
        <div data-reveal className="md:min-h-[440px]">
          {PEOPLE.map((item, index) => {
            const on = who === index
            return (
              <div key={item.name} className={`rounded-[10px] px-5 transition-colors duration-500 ${on ? 'bg-white/[0.055]' : ''}`}>
                <button type="button" aria-expanded={on} onClick={() => setWho(index)} className={`w-full py-4 text-left text-[19px] font-medium tracking-[-0.02em] transition-colors duration-500 md:text-[21px] ${on ? 'text-white' : 'text-white/50 hover:text-white/80'}`}>{item.name}</button>
                <div aria-hidden={!on} className={`lp-fold ${on ? 'is-open' : ''}`}>
                  <div className="min-h-0 overflow-hidden">
                    <p className="text-[14px] leading-[1.6] text-white/[0.65]">{item.copy}</p>
                    <Link to={item.to} tabIndex={on ? 0 : -1} className="lp-more mb-5 mt-4">{item.link} <span aria-hidden="true">→</span></Link>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
        <div data-reveal aria-hidden="true" className="lp-panel flex flex-col gap-3 rounded-[10px] p-4 md:p-5">
          <div key={who} className="lp-stage relative flex min-h-[270px] flex-1 items-center justify-center overflow-hidden rounded-[8px] md:min-h-[360px]">
            {person.flyers.map((id, index) => (
              <div key={id} className={`lp-fan absolute w-[44%] max-w-[250px] overflow-hidden rounded-[10px] shadow-[0_24px_60px_rgba(0,0,0,0.5)] ${index === 1 ? 'z-10' : ''}`} style={{ '--x': `${(index - 1) * 62}%`, '--r': `${(index - 1) * 7}deg`, '--s': index === 1 ? 1 : 0.86, animationDelay: `${index * 110}ms` } as React.CSSProperties}>
                <SecureImage src={`/assets/spyda-sample-${id}.jpeg`} alt="" className="block h-auto w-full" />
              </div>
            ))}
          </div>
          <div className="flex min-h-[56px] items-center gap-3 rounded-[8px] bg-background/80 px-4 py-3">
            <img src="/assets/spyda-logo.png" alt="" className="h-5 w-5 shrink-0 object-contain" />
            <span className="min-w-0 flex-1 text-[13px] font-medium text-white"><Typed key={who} text={person.prompt} run={seen} /></span>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[5px] bg-white text-black"><ArrowUp className="h-3.5 w-3.5" /></span>
          </div>
        </div>
      </div>
    </section>
  )
}

export function Tick({ children }: { children: ReactNode }) {
  return <li className="flex items-start gap-2.5 text-[13px] leading-[1.55] text-white/[0.65]"><Check className="mt-1 h-3 w-3 shrink-0 text-primary" strokeWidth={2.4} />{children}</li>
}
