import type { ReactNode } from 'react'
import { LazyMotion, MotionConfig } from 'motion/react'
import * as m from 'motion/react-m'

/**
 * Spyda's shared movement. One spring for things that slide, one short fade for
 * things that leave. Entrances stay in CSS (see "Shared movement" in index.css):
 * the engine downloads after the first paint, and nothing may be hidden while it
 * does. With reduced motion asked for, everything lands in place at once.
 */

export const GLIDE = { type: 'spring', stiffness: 520, damping: 42, mass: 0.8 } as const
export const LEAVE = { duration: 0.14, ease: 'easeIn' } as const

const loadFeatures = () => import('../../lib/motion-features').then(module => module.default)

export function MotionRoot({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={GLIDE}>
      <LazyMotion features={loadFeatures} strict>{children}</LazyMotion>
    </MotionConfig>
  )
}

/**
 * The highlight behind the chosen tab. Render it only inside the active tab
 * (which needs `relative isolate`); tabs sharing an `id` pass it along.
 */
export function SlidingPill({ id, className = '' }: { id: string; className?: string }) {
  return <m.span layoutId={id} aria-hidden="true" className={`absolute inset-0 -z-10 ${className}`} />
}
