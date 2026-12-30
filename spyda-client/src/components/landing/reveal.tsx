import { useEffect, type ReactNode } from 'react'

/** Brings everything marked `data-reveal` into focus as it scrolls into view. */
export function useReveal() {
  useEffect(() => {
    const items = [...document.querySelectorAll<HTMLElement>('.lp [data-reveal]')]
    if (typeof IntersectionObserver === 'undefined') { items.forEach(item => { item.dataset.in = '' }); return }
    const seen = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) { (entry.target as HTMLElement).dataset.in = ''; seen.unobserve(entry.target) }
    }, { rootMargin: '0px 0px -8% 0px' })
    items.forEach(item => seen.observe(item))
    return () => seen.disconnect()
  }, [])
}

/** A title whose words come into focus one after another. */
export function Title({ children, className = '' }: { children: string; className?: string }) {
  return (
    <h2 aria-label={children} className={`text-balance text-[clamp(31px,4.6vw,50px)] font-medium leading-[1.06] tracking-[-0.035em] text-white ${className}`}>
      {children.split(' ').map((word, i) => (
        <span key={i} aria-hidden="true"><span data-reveal className="inline-block" style={{ transitionDelay: `${80 + i * 55}ms` }}>{word}</span>{' '}</span>
      ))}
    </h2>
  )
}

export function Kicker({ children }: { children: ReactNode }) {
  return <p data-reveal className="mb-4 text-[10.5px] font-medium uppercase leading-[1.5] tracking-[0.14em] text-white/50">{children}</p>
}
