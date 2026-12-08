import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/**
 * Spyda tooltips, everywhere: hover (or keyboard-focus) any control that has
 * a `title`, or an icon-only control with an `aria-label`, and a dark label
 * with its name appears beside it after a short pause. The browser's own
 * title tooltip is suppressed while Spyda's shows, so there is never two.
 */

const DELAY = 380
const INTERACTIVE = 'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="menuitem"], [role="combobox"], label, input[type="range"], input[type="color"], [data-tip]'

type Tip = { text: string; x: number; y: number; place: 'top' | 'bottom' }

/** The name to show for an element, or null when it already says it in words. */
function tipText(element: HTMLElement) {
  const explicit = element.dataset.tip || element.getAttribute('title') || element.dataset.spydaTitle
  if (explicit) return explicit.trim() || null
  const label = element.getAttribute('aria-label')
  if (!label) return null
  // Controls that already show their name in words need no tooltip.
  const visible = (element.innerText || '').replace(/\s+/g, ' ').trim()
  if (visible && label.toLowerCase().startsWith(visible.toLowerCase().slice(0, 12))) return null
  if (visible.length > 2 && !/^[\d%×·.,:+\-–/ ]+$/.test(visible)) return null
  return label
}

export default function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null)
  const timer = useRef(0)
  const current = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const hide = () => {
      window.clearTimeout(timer.current)
      const element = current.current
      // Give the element its native title back.
      if (element?.dataset.spydaTitle != null) { element.setAttribute('title', element.dataset.spydaTitle); delete element.dataset.spydaTitle }
      current.current = null
      setTip(null)
    }
    const show = (element: HTMLElement) => {
      const text = tipText(element)
      if (!text) return
      // Hide the browser's own tooltip while ours shows.
      const title = element.getAttribute('title')
      if (title != null) { element.dataset.spydaTitle = title; element.removeAttribute('title') }
      current.current = element
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        if (current.current !== element || !element.isConnected) return
        const rect = element.getBoundingClientRect()
        const place = rect.top > 44 ? 'top' : 'bottom'
        setTip({ text, x: rect.left + rect.width / 2, y: place === 'top' ? rect.top - 8 : rect.bottom + 8, place })
      }, DELAY)
    }
    const over = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const element = (event.target as HTMLElement | null)?.closest<HTMLElement>(INTERACTIVE)
      if (element === current.current) return
      hide()
      if (element) show(element)
    }
    const focus = (event: FocusEvent) => {
      const element = (event.target as HTMLElement | null)?.closest<HTMLElement>(INTERACTIVE)
      if (!element || !element.matches(':focus-visible')) return
      hide()
      show(element)
    }
    document.addEventListener('pointerover', over, true)
    document.addEventListener('focusin', focus, true)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('focusout', hide, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('keydown', hide, true)
    return () => {
      document.removeEventListener('pointerover', over, true)
      document.removeEventListener('focusin', focus, true)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('focusout', hide, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('keydown', hide, true)
      window.clearTimeout(timer.current)
    }
  }, [])

  if (!tip) return null
  const left = Math.min(Math.max(tip.x, 90), window.innerWidth - 90)
  return createPortal(
    <div
      role="tooltip"
      className="spyda-tooltip pointer-events-none fixed z-[2000] max-w-[240px] -translate-x-1/2 rounded-lg border border-white/[0.12] bg-[#15161a]/95 px-2.5 py-1.5 text-center text-[11px] font-medium leading-4 text-white shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur"
      style={{ left, top: tip.y, transform: `translate(-50%, ${tip.place === 'top' ? '-100%' : '0'})` }}
    >
      {tip.text}
    </div>,
    document.body,
  )
}
