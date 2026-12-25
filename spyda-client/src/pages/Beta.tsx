import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, Clapperboard, ExternalLink, Loader2, Palette, ShieldCheck, Sparkles, UserCog, Users, X } from '../components/ui/icons'
import BetaBenefits from '../components/beta/BetaBenefits'
import TesterPanel from '../components/beta/TesterPanel'
import { useAuth } from '../lib/AuthContext'
import { devPreviewEnabled } from '../lib/dev-preview'
import { SIGN_UP_CREDITS } from '../lib/referral'
import { DEFAULT_PROGRAM, captureBetaCode, clearBetaCode, endBetaSignUp, fetchMyBeta, fetchProgram, joinBeta, pendingBetaCode, startBetaSignUp, type BetaMe, type BetaProgram, type BetaTrack } from '../lib/beta'

/**
 * spydadesign.xyz/beta: invites graphic designers, motion designers and video
 * editors to test Spyda. Joining needs a Spyda account (visitors are sent to
 * sign up and brought back), then an X account, then the track. The database
 * pays the credits, and the last step opens that track's group.
 */

type Track = {
  id: BetaTrack
  title: string
  group: string
  url: string
  icon: typeof Palette
  pitch: string
  tests: string[]
  glow: string
}

const TRACKS: Track[] = [
  {
    id: 'graphics',
    title: 'Graphics Designer',
    group: 'Spyda Graphics Designers',
    url: 'https://chat.whatsapp.com/F3NJn9QsmDl8dkiqx64dH8',
    icon: Palette,
    pitch: 'Flyers, posters and social posts in Canvas mode.',
    tests: ['Spyda AI flyers from a reference', 'Magic Layers on flat designs', 'Text effects, colour glows and frames', 'Your own fonts and saved elements'],
    glow: 'from-[#ff2fb2]/35 via-[#ff8a00]/20',
  },
  {
    id: 'motion',
    title: 'Motion Design',
    group: 'Spyda Motion Designers',
    url: 'https://chat.whatsapp.com/KJk733SBg6h2oVu5PLG3SD',
    icon: Sparkles,
    pitch: 'Bring designs to life with animation.',
    tests: ['Animate any layer: enter and loop motion', 'Claude turns a design into motion', 'Design to video in one step', 'Exports for reels and stories'],
    glow: 'from-[#7c3aed]/40 via-[#ec4899]/20',
  },
  {
    id: 'video',
    title: 'Video Editor',
    group: 'Spyda Video Editors',
    url: 'https://chat.whatsapp.com/Bkx48fAXXmkEEhqQJbpckY',
    icon: Clapperboard,
    pitch: 'Cut, caption and export in the Video editor.',
    tests: ['Spyda AI plans your cuts', 'Auto captions, titles and transitions', 'Fast offline export', 'Editing on your phone'],
    glow: 'from-[#22d3ee]/35 via-[#9dfab0]/20',
  },
]

const X_HANDLE = /^@?[A-Za-z0-9_]{1,15}$/

function XLogo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.77L17.75 3Zm-1.08 16.17h1.7L7.4 4.74H5.58l11.09 14.43Z" />
    </svg>
  )
}

function JoinButton({ onClick, label = 'Join the beta', disabled = false }: { onClick: () => void; label?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group inline-flex h-12 items-center justify-between gap-3 rounded-full bg-primary pl-6 pr-1.5 font-heading text-[12px] font-semibold uppercase tracking-[0.14em] text-primary-foreground shadow-[0_14px_40px_rgba(157,250,176,0.22)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_46px_rgba(157,250,176,0.3)] active:translate-y-0 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50`}
    >
      {label}
      <span className="grid h-9 w-9 place-items-center rounded-full bg-black/15 transition-transform duration-300 group-hover:translate-x-0.5">
        <ArrowRight className="h-4 w-4" />
      </span>
    </button>
  )
}

const PREVIEW_ME: BetaMe = { handle: 'yourname', track: 'graphics', rank: 'senior', removed: false, awards: [{ phase: 1, credits: 5000 }], invited: 2, invite_credits: 1000 }

export default function Beta() {
  const { session, loading } = useAuth()
  // Development only: 'spyda.previewBeta' shows the page as a new account or a tester.
  const [preview] = useState(() => (devPreviewEnabled() ? localStorage.getItem('spyda.previewBeta') : null))
  const signedIn = Boolean(session) || Boolean(preview)
  const [joining, setJoining] = useState(false)
  const [program, setProgram] = useState<BetaProgram>(DEFAULT_PROGRAM)
  const [me, setMe] = useState<BetaMe | null>(preview === 'member' ? PREVIEW_ME : null)
  const [checked, setChecked] = useState(false)
  const [params, setParams] = useSearchParams()
  const userId = session?.user.id
  const paused = !program.open && !me

  useEffect(() => {
    captureBetaCode(window.location.search)
    let active = true
    void fetchProgram().then(result => { if (active && result?.phases) setProgram(result) }).catch(() => undefined)
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (loading) return
    if (!userId) { setChecked(true); return }
    endBetaSignUp()
    let active = true
    setChecked(false)
    void fetchMyBeta().then(result => { if (active) setMe(result) }).catch(() => undefined).finally(() => { if (active) setChecked(true) })
    return () => { active = false }
  }, [loading, userId])

  const join = () => {
    if (me) document.getElementById('my-beta')?.scrollIntoView({ behavior: 'smooth' })
    else if (checked) setJoining(true)
  }

  // Back from sign-up: carry on where they left off.
  useEffect(() => {
    if (!checked || !params.has('join')) return
    setParams({}, { replace: true })
    if (!me) setJoining(true)
  }, [checked, me, params, setParams])

  useEffect(() => {
    const previous = document.title
    document.title = 'Spyda beta testers: designers, motion designers and video editors'
    return () => { document.title = previous }
  }, [])

  return (
    <div className="relative min-h-[100dvh] overflow-x-hidden bg-[#050807] text-foreground">
      {/* Soft colour light behind the page, like the flyers Spyda makes. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="beta-orb absolute -left-40 -top-40 h-[560px] w-[560px] rounded-full bg-[#0f7a59]/45 blur-[120px]" />
        <div className="beta-orb beta-orb--b absolute -right-40 top-[18%] h-[520px] w-[520px] rounded-full bg-[#7c3aed]/25 blur-[130px]" />
        <div className="beta-orb absolute bottom-[-200px] left-[30%] h-[520px] w-[520px] rounded-full bg-[#ff2fb2]/15 blur-[140px]" />
      </div>

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Link to="/" className="flex items-center gap-2.5" aria-label="Spyda home">
          <img src="/assets/spyda-logo.png" alt="" className="h-8 w-8 object-contain" />
          <span className="font-heading text-[15px] font-semibold">Spyda</span>
          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-primary ring-1 ring-primary/30">Beta</span>
        </Link>
        <button type="button" onClick={join} disabled={paused} className="spyda-glass rounded-full px-4 py-2 text-[12px] font-semibold transition-colors hover:text-primary">
          {me ? 'My beta' : 'Join'}
        </button>
      </header>

      <main className="relative z-10">
        {/* Hero */}
        <section className="mx-auto max-w-4xl px-5 pb-16 pt-10 text-center sm:px-8 sm:pt-16">
          <p className="beta-rise mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" /> Beta testers wanted
          </p>
          <h1 className="beta-rise font-heading text-[40px] font-semibold leading-[1.02] tracking-tight sm:text-[64px]" style={{ animationDelay: '80ms' }}>
            Test Spyda before<br className="hidden sm:block" /> <span className="bg-gradient-to-r from-[#9dfab0] via-[#5eead4] to-[#a78bfa] bg-clip-text text-transparent">everyone else.</span>
          </h1>
          <p className="beta-rise mx-auto mt-5 max-w-2xl text-[15px] leading-relaxed text-muted-foreground sm:text-[17px]" style={{ animationDelay: '160ms' }}>
            We're inviting graphic designers, motion designers and video editors to put every part of Spyda through real work, and tell us what to fix, keep and build next.
          </p>
          <div className="beta-rise mt-8 flex flex-col items-center gap-3" style={{ animationDelay: '240ms' }}>
            <JoinButton onClick={join} disabled={paused} label={me ? 'See my progress' : program.open ? `Join and get ${(program.phases[0]?.credits ?? 0).toLocaleString()} credits` : 'Joining is paused'} />
            <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <XLogo className="h-3.5 w-3.5 text-foreground" /> You need a Spyda account and an X account.
            </p>
          </div>
        </section>

        {me ? <TesterPanel me={me} program={program} preview={Boolean(preview) && !session} /> : null}

        <BetaBenefits program={program} />

        {/* Tracks */}
        <section className="mx-auto max-w-6xl px-5 pb-20 sm:px-8" aria-labelledby="tracks-title">
          <h2 id="tracks-title" className="mb-2 text-center font-heading text-[26px] font-semibold sm:text-[32px]">Pick what you'll test</h2>
          <p className="mx-auto mb-10 max-w-xl text-center text-[14px] text-muted-foreground">Each track has its own group, so you test the tools you actually use.</p>
          <div className="grid gap-4 md:grid-cols-3">
            {TRACKS.map((track, index) => (
              <article key={track.id} className="beta-rise group relative overflow-hidden rounded-[26px] border border-white/[0.09] bg-[#0b0f0d]/80 p-6 transition-transform duration-300 hover:-translate-y-1" style={{ animationDelay: `${index * 90}ms` }}>
                <span aria-hidden="true" className={`pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-gradient-to-br ${track.glow} to-transparent blur-2xl transition-opacity duration-500 group-hover:opacity-100 sm:opacity-70`} />
                <span className="relative grid h-11 w-11 place-items-center rounded-2xl bg-white/[0.06] text-primary ring-1 ring-white/10">
                  <track.icon className="h-5 w-5" />
                </span>
                <h3 className="relative mt-4 font-heading text-[19px] font-semibold">{track.title}</h3>
                <p className="relative mt-1 text-[13px] text-muted-foreground">{track.pitch}</p>
                <ul className="relative mt-4 space-y-2">
                  {track.tests.map(test => (
                    <li key={test} className="flex items-start gap-2 text-[13px] text-foreground/85">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" /> {test}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section className="mx-auto max-w-5xl px-5 pb-20 sm:px-8" aria-labelledby="how-title">
          <h2 id="how-title" className="mb-10 text-center font-heading text-[26px] font-semibold sm:text-[32px]">How joining works</h2>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: UserCog, title: 'Create your account', text: 'New to Spyda? We open the sign-up page, then bring you straight back here to join.' },
              { icon: XLogo, title: 'Have an X account', text: 'We only accept testers with an X account, and check it before letting you into the group. Follow @spydadesign while you are there.' },
              { icon: Users, title: 'Pick your track', text: 'Graphics Designer, Motion Design or Video Editor. Choose the one closest to your work.' },
              { icon: ShieldCheck, title: 'Join the group', text: 'Your credits land in your wallet, and you get the link to that track’s WhatsApp group. Share your X handle there and we’ll accept you.' },
            ].map((step, index) => (
              <li key={step.title} className="relative rounded-[22px] border border-white/[0.08] bg-white/[0.02] p-5">
                <span className="absolute right-5 top-4 font-heading text-[40px] font-semibold leading-none text-white/[0.06]">{index + 1}</span>
                <step.icon className="h-5 w-5 text-primary" />
                <h3 className="mt-3 font-heading text-[16px] font-semibold">{step.title}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Final call */}
        <section className="mx-auto max-w-4xl px-5 pb-24 sm:px-8">
          <div className="relative overflow-hidden rounded-[30px] border border-white/[0.1] bg-[linear-gradient(135deg,#0f7a59_0%,#0b3d2e_45%,#0a0f0d_100%)] p-8 text-center sm:p-12">
            <span aria-hidden="true" className="pointer-events-none absolute -bottom-24 left-1/2 h-56 w-[80%] -translate-x-1/2 rounded-full bg-[#ff2fb2]/20 blur-3xl" />
            <h2 className="relative font-heading text-[26px] font-semibold sm:text-[34px]">Your feedback shapes what ships.</h2>
            <p className="relative mx-auto mt-3 max-w-lg text-[14px] text-white/75">Early access to new tools, and a direct line to the people building Spyda.</p>
            <div className="relative mt-7 flex justify-center"><JoinButton onClick={join} disabled={paused} label={me ? 'See my progress' : paused ? 'Joining is paused' : 'Join now'} /></div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/[0.06] py-6 text-center text-[12px] text-muted-foreground">
        <Link to="/" className="hover:text-foreground">spydadesign.xyz</Link>
        <span className="mx-2 opacity-40">·</span>
        <a href="https://x.com/spydadesign" target="_blank" rel="noreferrer" className="hover:text-foreground">@spydadesign on X</a>
      </footer>

      {joining ? <JoinFlow signedIn={signedIn} preview={Boolean(preview) && !session} program={program} onJoined={setMe} onClose={() => setJoining(false)} /> : null}
    </div>
  )
}

/**
 * Join. Without a Spyda account it offers the sign-up page first. Then the X
 * account (required), the track, and the group with a reminder to share the
 * X handle there.
 */
function JoinFlow({ signedIn, preview, program, onJoined, onClose }: { signedIn: boolean; preview: boolean; program: BetaProgram; onJoined: (me: BetaMe) => void; onClose: () => void }) {
  const navigate = useNavigate()
  const [step, setStep] = useState<'account' | 'x' | 'track' | 'done'>(signedIn ? 'x' : 'account')
  const [saving, setSaving] = useState<Track['id'] | null>(null)
  const [error, setError] = useState('')
  const [handle, setHandle] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [picked, setPicked] = useState<Track | null>(null)
  const [closing, setClosing] = useState(false)
  const [copied, setCopied] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const clean = handle.trim().replace(/^@/, '')
  const valid = X_HANDLE.test(handle.trim())

  const close = () => {
    setClosing(true)
    window.setTimeout(onClose, 180)
  }

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const steps = ['account', 'x', 'track', 'done'] as const
  const first = (program.phases[0]?.credits ?? 0).toLocaleString()

  const toAccount = (mode: 'signup' | 'signin') => {
    startBetaSignUp()
    navigate('/auth', { state: { mode } })
  }

  const pick = async (track: Track) => {
    if (saving) return
    setSaving(track.id)
    setError('')
    try {
      const joined = preview ? { ...PREVIEW_ME, handle: clean, rank: null, invited: 0, invite_credits: 0 } : await joinBeta(clean, track.id, pendingBetaCode())
      clearBetaCode()
      setPicked(track)
      setStep('done')
      onJoined(joined)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'We could not add you just now. Try again.')
    } finally {
      setSaving(null)
    }
  }

  return createPortal(
    <div className="spyda-dialog fixed inset-0 z-[200] flex items-end justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:items-center sm:p-6" data-closing={closing || undefined}
      onPointerDown={event => { if (event.target === event.currentTarget) close() }}>
      <div aria-hidden="true" className="spyda-dialog__backdrop pointer-events-none absolute inset-0 bg-black/70 backdrop-blur-[6px]" />
      <div role="dialog" aria-modal="true" aria-labelledby="join-title"
        className="spyda-dialog__card relative max-h-[92dvh] w-full max-w-[460px] overflow-y-auto rounded-[28px] border border-white/[0.1] bg-[linear-gradient(180deg,#14201b_0%,#0d1210_55%,#0a0c0b_100%)] p-6 shadow-[0_30px_80px_rgba(0,0,0,0.6)]">
        <span aria-hidden="true" className="spyda-dialog__sheen pointer-events-none absolute inset-0" />
        <div className="relative mb-5 flex items-center gap-2">
          {step === 'track' ? (
            <button type="button" onClick={() => { setError(''); setStep('x') }} aria-label="Back" className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><ArrowLeft className="h-4 w-4" /></button>
          ) : null}
          <div className="flex flex-1 items-center gap-1.5" aria-label={`Step ${steps.indexOf(step) + 1} of 4`}>
            {steps.map((name, index) => (
              <span key={name} className={`h-1 flex-1 rounded-full transition-colors duration-300 ${index <= steps.indexOf(step) ? 'bg-primary' : 'bg-white/10'}`} />
            ))}
          </div>
          <button type="button" onClick={close} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><X className="h-4 w-4" /></button>
        </div>

        {step === 'account' ? (
          <div key="account" className="beta-step relative">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/15 text-primary"><UserCog className="h-6 w-6" /></span>
            <h2 id="join-title" className="mt-4 font-heading text-[21px] font-semibold">First, your Spyda account</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
              Your {first} beta credits go into your Spyda wallet, so you need an account before you join. We bring you straight back here after.
            </p>
            <button type="button" onClick={() => toAccount('signup')} className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary font-heading text-[13px] font-semibold text-primary-foreground transition-transform active:scale-[0.98]">
              Create my account <ArrowRight className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => toAccount('signin')} className="spyda-glass mt-2.5 flex h-12 w-full items-center justify-center rounded-full text-[13px] font-semibold">I have an account, sign in</button>
            <p className="mt-4 text-center text-[12px] text-muted-foreground">New accounts also start with {SIGN_UP_CREDITS.toLocaleString()} free credits.</p>
          </div>
        ) : step === 'x' ? (
          <div key="x" className="beta-step relative">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-black"><XLogo className="h-5 w-5" /></span>
            <h2 id="join-title" className="mt-4 font-heading text-[21px] font-semibold">Next, your X account</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
              Testers are only accepted with an X account. We check it before letting you into the group, so have it ready before you pick a track.
            </p>
            <form className="mt-5 space-y-3" onSubmit={event => { event.preventDefault(); if (valid && confirmed) setStep('track') }}>
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-medium text-foreground/85">Your X handle</span>
                <span className={`flex h-12 items-center rounded-2xl border bg-black/30 px-4 transition-colors focus-within:border-primary/60 ${handle && !valid ? 'border-red-400/60' : 'border-white/[0.1]'}`}>
                  <span className="text-muted-foreground">@</span>
                  <input ref={inputRef} value={handle.replace(/^@/, '')} onChange={event => setHandle(event.target.value.replace(/\s/g, ''))} maxLength={16} autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    placeholder="yourname" aria-invalid={Boolean(handle) && !valid} className="h-full min-w-0 flex-1 bg-transparent pl-0.5 text-[16px] outline-none placeholder:text-muted-foreground/50" />
                </span>
                {handle && !valid ? <span className="mt-1 block text-[11px] text-red-300">Up to 15 letters, numbers or underscores.</span> : null}
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl bg-white/[0.03] p-3 text-[12.5px] leading-snug text-foreground/85">
                <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#9dfab0]" />
                This is my X account, and I'll share it in the group so I can be accepted.
              </label>
              <button type="submit" disabled={!valid || !confirmed}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary font-heading text-[13px] font-semibold text-primary-foreground transition-[opacity,transform] active:scale-[0.98] disabled:opacity-35">
                Continue <ArrowRight className="h-4 w-4" />
              </button>
            </form>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[12px]">
              <a href="https://x.com/i/flow/signup" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">No X account? Create one <ExternalLink className="h-3 w-3" /></a>
              <a href="https://x.com/spydadesign" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">Follow @spydadesign <ExternalLink className="h-3 w-3" /></a>
            </div>
          </div>
        ) : step === 'track' ? (
          <div key="track" className="beta-step relative">
            <h2 id="join-title" className="font-heading text-[21px] font-semibold">What will you test?</h2>
            <p className="mt-1.5 text-[13px] text-muted-foreground">Pick one to join. {first} credits go to your wallet right away.</p>
            {error ? <p role="alert" className="mt-4 rounded-2xl bg-red-500/[0.12] px-4 py-3 text-[13px] leading-snug text-red-200">{error}</p> : null}
            <div className="mt-5 space-y-2.5">
              {TRACKS.map((track, index) => (
                <button key={track.id} type="button" disabled={Boolean(saving)}
                  onClick={() => void pick(track)}
                  className="spyda-glass beta-option group flex w-full items-center gap-3.5 rounded-2xl p-3.5 text-left transition-[background-color,border-color,transform] duration-200 hover:-translate-y-0.5 hover:bg-primary/[0.08] active:scale-[0.99]"
                  style={{ animationDelay: `${index * 60 + 60}ms` }}>
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-primary ring-1 ring-white/10 transition-transform duration-300 group-hover:scale-110">
                    <track.icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-heading text-[15px] font-semibold">{track.title}</span>
                    <span className="block truncate text-[12px] text-muted-foreground">{track.pitch}</span>
                  </span>
                  {saving === track.id ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" /> : <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />}
                </button>
              ))}
            </div>
            <p className="mt-4 text-center text-[11.5px] text-muted-foreground">Joining as <span className="font-semibold text-foreground">@{clean}</span></p>
          </div>
        ) : picked ? (
          <div key="done" className="beta-step relative text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-primary/15 text-primary ring-1 ring-primary/30"><Check className="h-6 w-6" /></span>
            <h2 id="join-title" className="mt-4 font-heading text-[21px] font-semibold">You're in the beta</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
              {first} Spyda Credits are in your wallet. Now join {picked.group} on WhatsApp and send your X handle there, so we can accept you.
            </p>
            <div className="mx-auto mt-5 flex max-w-[300px] items-center gap-2 rounded-2xl border border-white/[0.1] bg-black/30 p-1.5 pl-4">
              <XLogo className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate text-left font-semibold">@{clean}</span>
              <button type="button" onClick={() => { void navigator.clipboard?.writeText(`@${clean}`).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1600) }) }}
                className="h-9 rounded-xl bg-white/[0.08] px-3 text-[12px] font-semibold hover:bg-white/[0.14]">{copied ? 'Copied' : 'Copy'}</button>
            </div>
            <a href={picked.url} target="_blank" rel="noreferrer"
              className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary font-heading text-[13px] font-semibold text-primary-foreground active:scale-[0.98]">
              Open the WhatsApp group <ExternalLink className="h-4 w-4" />
            </a>
            <button type="button" onClick={close} className="mt-3 text-[12px] text-muted-foreground hover:text-foreground">See my progress and invite link</button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}
