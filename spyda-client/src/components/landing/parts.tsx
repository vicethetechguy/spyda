import { useEffect, useState } from 'react'

/** Shared by the landing page and the sign-in page, so they read as one place. */

export const CORNER = 'absolute text-[10.5px] font-medium uppercase leading-[1.5] tracking-[0.14em] tabular-nums text-white/90 [text-shadow:0_0_3px_rgba(0,0,0,0.9),0_0_12px_rgba(0,0,0,0.95)]'
export const BUTTON = 'inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[7px] bg-primary px-6 text-[14px] font-semibold tracking-tight text-primary-foreground transition-[filter,transform] duration-200 hover:brightness-110 active:scale-[0.98]'
export const SOFT_BUTTON = 'lp-soft-button inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[7px] px-6 text-[14px] font-semibold tracking-tight text-white transition-transform duration-200 active:scale-[0.98]'
/** The sign-in page, open on Create account. */
export const SIGN_UP = '/auth?mode=signup'

export function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return <>{now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}<br />{now.toLocaleTimeString('en-GB')}</>
}
