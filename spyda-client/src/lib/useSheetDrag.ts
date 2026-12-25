import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

/** Pull a bottom sheet down by its handle to close it: a long pull or a quick flick. */
export function useSheetDrag(onClose: () => void, enabled = true) {
  const [drag, setDrag] = useState<number | null>(null)
  const start = useRef({ y: 0, at: 0 })
  return {
    /** Pixels pulled down, or null when it is not being held. */
    drag,
    handle: {
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        if (!enabled || (event.target as HTMLElement).closest('button')) return
        start.current = { y: event.clientY, at: event.timeStamp }
        event.currentTarget.setPointerCapture(event.pointerId)
        setDrag(0)
      },
      onPointerMove: (event: ReactPointerEvent) => { if (drag !== null) setDrag(Math.max(0, event.clientY - start.current.y)) },
      onPointerUp: (event: ReactPointerEvent) => {
        if (drag === null) return
        const distance = event.clientY - start.current.y
        const speed = distance / Math.max(1, event.timeStamp - start.current.at)
        setDrag(null)
        if (distance > 130 || (distance > 30 && speed > 0.5)) onClose()
      },
      onPointerCancel: () => setDrag(null),
    },
  }
}
