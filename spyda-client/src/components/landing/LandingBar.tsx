import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { LEAVE, SlidingPill } from '../ui/MotionKit'

/**
 * The landing page is long and its menu sits in the hero, so once the hero is
 * gone this small bar takes over: where you are, where you can go, and the way in.
 */
export default function LandingBar({ links }: { links: ReadonlyArray<readonly [string, string]> }) {
  const [shown, setShown] = useState(false)
  const [current, setCurrent] = useState<string | null>(null)

  useEffect(() => {
    const hero = document.querySelector('main > section')
    if (!hero || typeof IntersectionObserver === 'undefined') return
    const past = new IntersectionObserver(([entry]) => setShown(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0))
    past.observe(hero)
    // The section crossing the upper middle of the screen is the current one.
    const reading = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const href = `#${entry.target.id}`
        if (entry.isIntersecting) setCurrent(href)
        else setCurrent(value => (value === href ? null : value))
      }
    }, { rootMargin: '-35% 0px -64% 0px' })
    for (const [href] of links) {
      const section = document.querySelector(href)
      if (section) reading.observe(section)
    }
    return () => { past.disconnect(); reading.disconnect() }
  }, [links])

  return (
    <AnimatePresence>
      {shown ? (
        <m.div key="bar" exit={{ opacity: 0, y: -16 }} transition={LEAVE} className="landing-bar fixed inset-x-0 top-3 z-50 mx-auto flex h-12 w-fit max-w-[calc(100vw-1.5rem)] items-center gap-1 rounded-full bg-[#0b1311]/85 pl-4 pr-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_18px_50px_rgba(0,0,0,0.5)] backdrop-blur-xl">
          <Link to="/" onClick={() => window.scrollTo({ top: 0 })} className="mr-2 flex items-center gap-2" aria-label="Back to the top">
            <img src="/assets/spyda-logo.png" alt="" className="h-6 w-6 object-contain" />
            <span className="font-heading text-[15px] font-semibold">Spyda</span>
          </Link>
          <nav aria-label="Page sections" className="hidden items-center lg:flex">
            {links.map(([href, label]) => (
              <a key={href} href={href} aria-current={current === href ? 'true' : undefined}
                className={`relative isolate whitespace-nowrap rounded-full px-3.5 py-2 text-[12.5px] font-medium transition-colors ${current === href ? 'text-white' : 'text-white/60 hover:text-white'}`}>
                {current === href ? <SlidingPill id="landing-section" className="rounded-full bg-white/[0.1]" /> : null}
                {label}
              </a>
            ))}
          </nav>
          <Link to="/auth" className="ml-6 inline-flex h-9 items-center whitespace-nowrap rounded-full bg-primary px-4 text-[12.5px] font-semibold text-primary-foreground transition-[filter,transform] hover:brightness-110 active:scale-[0.97] lg:ml-2">Open Spyda</Link>
        </m.div>
      ) : null}
    </AnimatePresence>
  )
}
