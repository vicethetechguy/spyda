import { useLayoutEffect, useRef, type RefObject } from 'react'

/** When `view` changes, its scroll box starts at the top and the new content settles in. */
export function useEnter<T extends HTMLElement>(ref: RefObject<T | null>, view: string) {
  const shown = useRef(view)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || shown.current === view) return
    shown.current = view
    node.scrollTop = 0
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const enter = node.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
    return () => enter.cancel()
  }, [ref, view])
}
