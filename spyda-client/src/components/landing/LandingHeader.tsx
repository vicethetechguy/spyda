import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { isFreePeriod } from '../../lib/free-period'
import { ArrowRight, ChevronDown, Download, X } from '../ui/icons'

type Item = { label: string; detail: string; to: string }
export const MENUS: ReadonlyArray<{ label: string; items: readonly Item[] }> = [
  { label: 'Create', items: [
    { label: 'Spyda AI', detail: 'Say it, and your design changes', to: '/workspace' },
    { label: 'Design Studio', detail: 'Edit every layer by hand', to: '/canvas' },
    { label: 'Video editor', detail: 'Cut, colour, titles and effects', to: '/video' },
    { label: 'Motion studio', detail: 'Bring a flyer to life', to: '/motion' },
  ] },
  { label: 'Explore', items: [
    { label: 'How it works', detail: 'From reference to finished design', to: '#how' },
    { label: 'Tools', detail: 'Everything inside Spyda', to: '#features' },
    { label: 'Examples', detail: 'Designs to start from', to: '#samples' },
    { label: 'Questions', detail: 'Before you upload', to: '#faq' },
  ] },
  { label: 'Earn', items: [
    { label: 'Spyda Token', detail: 'Rewards for the credits you use', to: '#economy' },
    { label: 'Beta program', detail: 'Try new things first', to: '/beta' },
  ] },
]

/** A link to a part of this page, or to another page. */
export function Go({ to, children, ...rest }: { to: string; children: React.ReactNode; className?: string; onClick?: () => void }) {
  return to.startsWith('#') ? <a href={to} {...rest}>{children}</a> : <Link to={to} {...rest}>{children}</Link>
}

export default function LandingHeader({ onInstall }: { onInstall: (() => void) | null }) {
  const [open, setOpen] = useState(false)
  const [menu, setMenu] = useState<string | null>(null)
  const [scrolled, setScrolled] = useState(false)
  const nav = useRef<HTMLElement>(null)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 120)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!menu && !open) return
    const away = (event: PointerEvent) => { if (!nav.current?.contains(event.target as Node)) setMenu(null) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMenu(null); setOpen(false) } }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', escape)
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', escape) }
  }, [menu, open])

  useEffect(() => {
    if (!open) return
    const before = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => { document.documentElement.style.overflow = before }
  }, [open])

  const link = 'flex items-center gap-1.5 rounded-[7px] px-3 py-2 text-[13.5px] font-medium text-white/85 transition-colors hover:text-white'
  return (
    <>
      <header className="fixed inset-x-0 top-0 z-50 pt-[env(safe-area-inset-top)] text-white">
        <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-background via-background/85 to-transparent transition-opacity duration-300 ${scrolled && !open ? 'opacity-100' : 'opacity-0'}`} />
        <div className={`lp-fold relative ${scrolled || open ? '' : 'is-open'}`}>
          <div className="min-h-0 overflow-hidden">
            <a href="#pricing" tabIndex={scrolled || open ? -1 : 0} className="lp-notice flex h-9 items-center justify-center gap-2 px-4 text-[12px] font-medium text-white">
              <span className="truncate">{isFreePeriod() ? 'Merry Christmas: free until January 1' : 'Free to use. Pay only when you download'}</span>
              <ArrowRight className="h-3 w-3 shrink-0" />
            </a>
          </div>
        </div>
        <div className="relative flex h-16 items-center justify-between px-5 md:px-10">
          <nav ref={nav} aria-label="Primary" className="hidden items-center gap-1 lg:flex">
            {MENUS.map((group, index) => (
              <div key={group.label} className={`relative ${index ? '' : '-ml-3'}`}>
                <button type="button" aria-expanded={menu === group.label} onClick={() => setMenu(menu === group.label ? null : group.label)} className={link}>
                  {group.label}<ChevronDown className={`h-3 w-3 transition-transform ${menu === group.label ? 'rotate-180' : ''}`} />
                </button>
                {menu === group.label ? (
                  <div className="lp-menu-in lp-window absolute left-0 top-11 w-[280px] p-2">
                    {group.items.map(item => (
                      <Go key={item.label} to={item.to} onClick={() => setMenu(null)} className="block rounded-[7px] px-3 py-2.5 transition-colors hover:bg-white/[0.07]">
                        <span className="block text-[13.5px] font-semibold text-white">{item.label}</span>
                        <span className="mt-0.5 block text-[12px] text-white/60">{item.detail}</span>
                      </Go>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
            <a href="#pricing" className={link}>Pricing</a>
          </nav>
          <Link to="/" onClick={() => { setOpen(false); window.scrollTo({ top: 0 }) }} aria-label="Spyda home" tabIndex={scrolled || open ? 0 : -1} className={`flex items-center gap-2 transition-opacity duration-300 lg:absolute lg:left-1/2 lg:-translate-x-1/2 ${scrolled || open ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
            <img src="/assets/spyda-logo.png" alt="" className="h-7 w-7 object-contain" />
            <span className="text-[18.5px] font-semibold tracking-[-0.04em]">Spyda</span>
          </Link>
          <div className="flex items-center gap-1.5">
            {onInstall ? <button type="button" onClick={onInstall} className={`${link} hidden xl:flex`}><Download className="h-3.5 w-3.5" /> Install</button> : null}
            <Link to="/auth" className={`${link} hidden sm:flex`}>Sign in</Link>
            <Link to="/auth" className="lp-soft-button inline-flex h-10 items-center rounded-[7px] px-4 text-[13.5px] font-semibold text-white">Open Spyda</Link>
            <button type="button" onClick={() => setOpen(value => !value)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} className="-mr-2 grid h-11 w-11 place-items-center lg:hidden">
              {open ? <X className="h-5 w-5" /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="h-6 w-6"><path d="M21 8.5H3M21 15.5H10" /></svg>}
            </button>
          </div>
        </div>
      </header>

      {open ? (
        <div className="lp-menu-in slim-scroll fixed inset-0 z-40 overflow-y-auto bg-background px-5 pb-10 pt-[calc(5rem+env(safe-area-inset-top))] lg:hidden">
          {MENUS.map(group => (
            <section key={group.label} className="mb-8">
              <p className="mb-2 text-[13px] font-medium text-white/55">{group.label}</p>
              {group.items.map(item => (
                <Go key={item.label} to={item.to} onClick={() => setOpen(false)} className="flex items-center justify-between py-2 text-[25px] font-medium tracking-[-0.03em] text-white active:opacity-60">
                  {item.label}<ArrowRight className="h-4 w-4 text-primary" />
                </Go>
              ))}
            </section>
          ))}
          <a href="#pricing" onClick={() => setOpen(false)} className="mb-8 flex items-center justify-between py-2 text-[25px] font-medium tracking-[-0.03em] text-white">Pricing<ArrowRight className="h-4 w-4 text-primary" /></a>
          <div className="grid grid-cols-2 gap-2.5">
            {onInstall
              ? <button type="button" onClick={() => { setOpen(false); onInstall() }} className="lp-soft-button inline-flex h-12 items-center justify-center gap-2 rounded-[7px] text-[13.5px] font-semibold text-white"><Download className="h-4 w-4" /> Install app</button>
              : <Link to="/auth" className="lp-soft-button inline-flex h-12 items-center justify-center rounded-[7px] text-[13.5px] font-semibold text-white">Sign in</Link>}
            <Link to="/auth" className="inline-flex h-12 items-center justify-center rounded-[7px] bg-primary text-[13.5px] font-semibold text-primary-foreground">Open Spyda</Link>
          </div>
        </div>
      ) : null}
    </>
  )
}
