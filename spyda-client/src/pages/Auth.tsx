import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck } from '../components/ui/icons'
import BrandMark from '../components/brand/BrandMark'
import LightRing from '../components/landing/LightRing'
import { BUTTON, CORNER, Clock, SOFT_BUTTON } from '../components/landing/parts'
import { isFreePeriod } from '../lib/free-period'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/AuthContext'
import { passwordStrength } from '../lib/password-strength'
import { clearReferral, pendingReferral } from '../lib/referral'
import { BETA_JOIN_PATH, betaJoinPending } from '../lib/beta'

const STRENGTH_COLORS = ['bg-white/10', 'bg-red-400', 'bg-amber-300', 'bg-[#8bd3ff]', 'bg-primary']

/** The ring of light opens a little wider for the longer form, and while it is thinking. */
function useRingOpening(target: number) {
  const opening = useRef(target)
  useEffect(() => {
    let frame = 0
    const ease = () => {
      opening.current += (target - opening.current) * 0.06
      if (Math.abs(target - opening.current) > 0.001) frame = requestAnimationFrame(ease)
      else opening.current = target
    }
    frame = requestAnimationFrame(ease)
    return () => cancelAnimationFrame(frame)
  }, [target])
  return opening
}

/** What went wrong, in plain words. */
function plainError(caught: unknown) {
  const text = caught instanceof Error ? caught.message : ''
  if (/invalid login credentials/i.test(text)) return 'That email and password do not match. Check them and try again.'
  if (/email not confirmed/i.test(text)) return 'Confirm your email first: open the link we sent to your inbox, then sign in.'
  if (/already registered/i.test(text)) return 'This email already has an account. Sign in instead.'
  if (/failed to fetch|network/i.test(text)) return 'Spyda could not connect. Check your internet and try again.'
  return text || 'Spyda could not complete authentication. Try again.'
}

const FIELD = 'auth-field flex h-[52px] items-center gap-3 rounded-[9px] pl-4 pr-1.5'
const INPUT = 'h-full min-w-0 flex-1 bg-transparent text-[16px] font-medium text-white outline-none placeholder:text-white/45 md:text-[14px]'

export default function Auth() {
  const { session, signIn, loading: sessionLoading } = useAuth()
  const location = useLocation()
  const [invite, setInvite] = useState(pendingReferral)
  // They came from the beta page and go back there with their account.
  const [toBeta] = useState(betaJoinPending)
  // An invite link opens on Create account.
  const [isSignUp, setIsSignUp] = useState(() => {
    const asked = new URLSearchParams(location.search)
    return location.state?.mode === 'signup' || asked.get('mode') === 'signup' || asked.has('ref')
  })
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [mfaStatus, setMfaStatus] = useState<'checking' | 'required' | 'clear' | 'error'>('checking')
  const [mfaFactorId, setMfaFactorId] = useState('')
  const [mfaCode, setMfaCode] = useState('')

  useEffect(() => {
    let active = true
    if (!session) {
      setMfaStatus('clear')
      setMfaFactorId('')
      return () => { active = false }
    }

    setMfaStatus('checking')
    Promise.all([
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      supabase.auth.mfa.listFactors(),
    ]).then(([assurance, factorResult]) => {
      if (!active) return
      const verifiedFactor = factorResult.data?.totp?.find(factor => factor.status === 'verified')
      const needsMfa = assurance.data?.nextLevel === 'aal2' && assurance.data?.currentLevel !== 'aal2'
      if (needsMfa) {
        if (verifiedFactor) {
          setMfaFactorId(verifiedFactor.id)
          setMfaStatus('required')
        } else {
          console.error('MFA required but no verified TOTP factor found.')
          setMfaStatus('error')
        }
      } else {
        setMfaStatus('clear')
      }
    }).catch((err) => {
      console.error('MFA check failed:', err)
      if (active) setMfaStatus('error')
    })

    return () => { active = false }
  }, [session])

  const isMfa = mfaStatus === 'required'
  const isError = mfaStatus === 'error'
  const busy = loading || sessionLoading || mfaStatus === 'checking'
  const ring = useRingOpening((window.innerWidth < 768 ? 0 : isSignUp && !isMfa && !isError ? 0.2 : 0.1) + (busy ? 0.12 : 0))

  if (session && mfaStatus === 'clear') return <Navigate to={toBeta ? BETA_JOIN_PATH : '/workspace'} replace />

  const switchMode = (signUp: boolean) => {
    setIsSignUp(signUp)
    setError(null)
    setMessage(null)
    setPassword('')
  }

  const handleAuth = async (event: React.FormEvent) => {
    event.preventDefault()
    setLoading(true)
    setError(null)
    setMessage(null)

    try {
      if (isSignUp) {
        const { error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            ...(invite ? { data: { referral_code: invite } } : {}),
            ...(toBeta ? { emailRedirectTo: `${window.location.origin}${BETA_JOIN_PATH}` } : {}),
          },
        })
        if (signUpError) throw signUpError
        clearReferral()
        setInvite(null)
        setMessage(toBeta
          ? 'Your account is ready. Confirm your email if we sent you a link, then sign in here and we take you back to the beta.'
          : 'Your account is ready. Check your inbox if email verification is enabled, then sign in.')
        setIsSignUp(false)
        setPassword('')
      } else {
        setMfaStatus('checking')
        await signIn(email, password)
      }
    } catch (caught) {
      setError(plainError(caught))
      setMfaStatus('clear')
    } finally {
      setLoading(false)
    }
  }

  const handleMfa = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!mfaFactorId || mfaCode.length !== 6) {
      setError('Enter the 6-digit code from your authenticator app.')
      return
    }

    setLoading(true)
    setError(null)
    const { error: verificationError } = await supabase.auth.mfa.challengeAndVerify({ factorId: mfaFactorId, code: mfaCode })
    setLoading(false)
    if (verificationError) {
      setError(verificationError.message)
      return
    }
    setMfaStatus('clear')
  }

  const strength = passwordStrength(password)

  const [line, accent] = isError ? ['We could not', 'check your account']
    : isMfa ? ['One more step:', 'confirm it is you']
      : isSignUp ? ['Make your next', 'design yours']
        : ['Pick up', 'where you left off']
  const lede = isError
    ? 'Your security settings did not load. It may pass: try again in a moment.'
    : isMfa
      ? 'Enter the code showing in your authenticator app.'
      : isSignUp
        ? toBeta
          ? 'Create your account and claim 1,000 Spyda Credits. Then we take you back to join the beta.'
          : `${invite ? 'A friend invited you. ' : ''}Claim 1,000 Spyda Credits when you join. ${isFreePeriod() ? 'Everything is free until January 31.' : 'No card needed.'}`
        : 'Your chats, designs and SPYDA rewards are waiting.'
  const account = !isMfa && !isError
  const view = isError ? 'error' : isMfa ? 'mfa' : isSignUp ? 'signup' : 'signin'

  return (
    <div className="lp relative flex min-h-[100dvh] flex-col bg-background font-sans text-foreground">
      <div className="fixed inset-0"><LightRing gone={ring} /></div>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 hidden lg:block">
        <p className={`${CORNER} left-10 top-28`}>Flyers / Motion / Video<br />Canvas / Templates / Spyda AI</p>
        <p className={`${CORNER} right-10 top-28 text-right`}><Clock /></p>
        <p className={`${CORNER} bottom-9 left-10 flex items-center gap-2`}><ShieldCheck className="h-3.5 w-3.5 text-primary" /> Protected sign-in</p>
        <p className={`${CORNER} bottom-9 right-10 text-right`}>Two-factor ready</p>
      </div>

      <header className="relative z-10 flex h-16 shrink-0 items-center justify-between px-5 pt-[env(safe-area-inset-top)] md:px-10">
        <Link to="/" className="-ml-3 flex h-11 items-center gap-2 rounded-[7px] px-3 text-[13.5px] font-medium text-white/85 transition-colors hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Home</Link>
        {account ? <button type="button" onClick={() => switchMode(!isSignUp)} className="lp-soft-button inline-flex h-10 items-center rounded-[7px] px-4 text-[13.5px] font-semibold text-white">{isSignUp ? 'Sign in' : 'Create account'}</button> : null}
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center px-5 pb-[calc(3rem+env(safe-area-inset-bottom))] pt-4 short:pb-8 short:pt-0">
        <div key={view} className="text-center">
          <Link to="/" aria-label="Spyda home" className="mb-6 inline-flex items-center gap-2.5 short:mb-4">
            <BrandMark size={38} animated />
            <span className="text-[26px] font-semibold tracking-[-0.04em] text-white">Spyda</span>
          </Link>
          <h1 className="text-[clamp(29px,8.4vw,40px)] font-medium leading-[1.08] tracking-[-0.04em] text-white">
            <span className="lp-focus-in block" style={{ animationDelay: '0.05s' }}>{line}</span>{' '}
            <span className="lp-focus-in block text-primary" style={{ animationDelay: '0.15s' }}>{accent}</span>
          </h1>
          <p className="lp-focus-in mx-auto mt-4 max-w-[330px] text-balance text-[14.5px] leading-[1.55] text-white/70" style={{ animationDelay: '0.25s' }}>{lede}</p>
        </div>

        {isError ? (
          <div className="mt-7 grid gap-2.5">
            <button type="button" onClick={() => window.location.reload()} className={`${BUTTON} !h-[52px] w-full`}>Try again</button>
            <button type="button" onClick={() => { void supabase.auth.signOut().finally(() => window.location.assign('/')) }} className={`${SOFT_BUTTON} !h-[52px] w-full`}>Sign out</button>
          </div>
        ) : (
          <form onSubmit={isMfa ? handleMfa : handleAuth} className="lp-focus-in mt-7 grid gap-2.5 short:mt-5" style={{ animationDelay: '0.2s' }}>
            {error && <div role="alert" className="auth-note auth-note--wrong">{error}</div>}
            {message && <div role="status" className="auth-note">{message}</div>}

            {isMfa ? (
              <div className={`${FIELD} !px-4`}>
                <input id="mfa-code" aria-label="Authenticator code" inputMode="numeric" autoComplete="one-time-code" autoFocus required maxLength={6} value={mfaCode} onChange={event => setMfaCode(event.target.value.replace(/\D/g, ''))} placeholder="000000" className={`${INPUT} text-center font-mono !text-[20px] tracking-[0.45em] indent-[0.45em]`} />
              </div>
            ) : (
              <>
                <label className={FIELD}>
                  <Mail className="h-4 w-4 shrink-0 text-primary" />
                  <span className="sr-only">Email</span>
                  <input id="auth-email" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" autoComplete="email" enterKeyHint="next" required value={email} onChange={event => setEmail(event.target.value)} placeholder="Your email" className={INPUT} />
                </label>
                <div className={FIELD}>
                  <Lock className="h-4 w-4 shrink-0 text-primary" />
                  <label htmlFor="auth-password" className="sr-only">Password</label>
                  <input id="auth-password" type={showPassword ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" autoComplete={isSignUp ? 'new-password' : 'current-password'} enterKeyHint="go" minLength={isSignUp ? 8 : undefined} required value={password} onChange={event => setPassword(event.target.value)} placeholder={isSignUp ? 'Choose a password' : 'Your password'} aria-describedby={isSignUp ? 'password-strength' : undefined} className={INPUT} />
                  <button type="button" onClick={() => setShowPassword(previous => !previous)} aria-label={showPassword ? 'Hide password' : 'Show password'} title={showPassword ? 'Hide password' : 'Show password'} className="grid h-11 w-10 shrink-0 place-items-center rounded-[6px] text-white/60 transition-colors hover:text-white">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                </div>
                <div className={`lp-fold ${isSignUp ? 'is-open' : '-mt-2.5'}`}>
                  <div className="min-h-0 overflow-hidden">
                    <div id="password-strength" className="flex items-center gap-3 px-1 py-1" aria-live="polite">
                      <div className="grid flex-1 grid-cols-4 gap-1.5" aria-hidden="true">
                        {[1, 2, 3, 4].map(step => <span key={step} className={`h-1 rounded-full transition-colors duration-300 ${strength.score >= step ? STRENGTH_COLORS[strength.score] : 'bg-white/15'}`} />)}
                      </div>
                      <span className="w-20 text-right text-[11.5px] text-white/70">{strength.label || '8+ characters'}</span>
                    </div>
                  </div>
                </div>
              </>
            )}

            <button type="submit" disabled={busy} className={`${BUTTON} group mt-1.5 !h-[52px] w-full disabled:cursor-not-allowed disabled:opacity-60`}>
              {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-label="One moment" /> : isMfa ? 'Verify and continue' : isSignUp ? 'Create my account' : 'Sign in'}
              {!busy && <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />}
            </button>
          </form>
        )}

        {account ? (
          <div className="mt-5 text-center text-[13.5px] text-white/70 [text-shadow:0_0_10px_rgba(0,0,0,0.9)]">
            <p>
              {isSignUp ? 'Already have an account?' : 'New to Spyda?'}{' '}
              <button type="button" onClick={() => switchMode(!isSignUp)} className="-my-2 py-2 font-semibold text-primary transition-opacity hover:opacity-80">{isSignUp ? 'Sign in' : 'Create an account'}</button>
            </p>
            {isSignUp ? <p className="mt-2 text-[12px] text-white/60">Use only designs and assets you have the right to use.</p> : null}
          </div>
        ) : null}
      </main>
    </div>
  )
}
