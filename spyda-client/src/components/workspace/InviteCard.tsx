import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Gift, Share } from '../ui/icons'
import { SIGN_UP_CREDITS, fetchMyReferral, inviteLink, type Referral } from '../../lib/referral'

/** Refer a friend: the person's own link, and what it has earned them. */
export default function InviteCard({ userId, className = 'mt-6' }: { userId?: string; className?: string }) {
  const [referral, setReferral] = useState<Referral | null>(null)
  const [copied, setCopied] = useState(false)
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // Development only: shows the card without an account.
    if (import.meta.env.DEV && localStorage.getItem('spyda.previewReferral')) { setReferral({ code: 'AB12CD34', joined: 2, waiting: 1, earned: 200, reward: 100 }); return }
    if (!userId) return
    let active = true
    void fetchMyReferral().then(result => { if (active) setReferral(result) }).catch(() => undefined)
    return () => { active = false }
  }, [userId])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  if (!referral) return null
  const link = inviteLink(referral.code)
  const gift = SIGN_UP_CREDITS.toLocaleString()

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true) } catch { field.current?.select() }
  }
  const share = () => void navigator.share({ title: 'Spyda', text: `Sign up for Spyda with my link and claim ${gift} Spyda Credits.`, url: link }).catch(() => undefined)

  return (
    <section aria-label="Refer a friend" className={`rounded-xl border border-primary/25 bg-[linear-gradient(135deg,rgba(157,250,176,0.12),rgba(157,250,176,0.03)_60%)] p-5 ${className}`}>
      <div className="flex items-start gap-3.5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-primary"><Gift className="h-5 w-5" aria-hidden /></span>
        <div className="min-w-0">
          <h3 className="font-heading text-lg font-semibold leading-snug">Refer a friend, earn {referral.reward.toLocaleString()} Spyda Credits</h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Your friend gets {gift} Spyda Credits when they sign up with your link. You get {referral.reward.toLocaleString()} once they confirm their email.</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <input ref={field} readOnly value={link} aria-label="Your invite link" onFocus={event => event.target.select()} className="h-11 min-w-0 flex-[1_1_220px] rounded-lg border border-white/[0.1] bg-black/25 px-3.5 text-sm text-foreground outline-none focus:border-primary/60" />
        <button type="button" onClick={() => void copy()} className="inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 sm:flex-none">
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} <span aria-live="polite">{copied ? 'Copied' : 'Copy link'}</span>
        </button>
        {typeof navigator.share === 'function' ? (
          <button type="button" onClick={share} className="spyda-glass inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold sm:flex-none"><Share className="h-4 w-4" aria-hidden /> Share</button>
        ) : null}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        <b className="text-foreground">{referral.joined.toLocaleString()}</b> joined · <b className="text-foreground">{referral.earned.toLocaleString()}</b> credits earned
        {referral.waiting ? <> · {referral.waiting.toLocaleString()} still to confirm their email</> : null}
      </p>
    </section>
  )
}
