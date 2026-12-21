import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { pagesPending } from '../lib/route-preload'

/**
 * Moving between pages: the page you are on stays up while the next one
 * downloads, with a thin line at the top if that takes a moment, then the new
 * page fades in. The fade runs on #root and only touches opacity, so fixed
 * panels and full-height editors keep their layout.
 */
export default function RouteMotion() {
  const { pathname } = useLocation()
  const section = pathname.split('/')[1]
  const shown = useRef(section)
  const loading = useSyncExternalStore(pagesPending.subscribe, pagesPending.get)

  useLayoutEffect(() => {
    if (shown.current === section) return
    shown.current = section
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const fade = document.getElementById('root')?.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 200, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
    return () => fade?.cancel()
  }, [section])

  return loading ? <div role="progressbar" aria-label="Opening page" className="route-line" /> : null
}
