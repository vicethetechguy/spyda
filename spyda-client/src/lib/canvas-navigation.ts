type WheelInput = Pick<WheelEvent, 'deltaMode' | 'deltaX' | 'deltaY' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>

export function canvasWheel(event: WheelInput, zoom: number, pageWidth: number) {
  const zooming = event.altKey || event.ctrlKey || event.metaKey
  // Leave ordinary two-axis scrolling and trackpad inertia to the browser.
  if (!zooming && !event.shiftKey) return null
  // Browsers may already have swapped the axes for Shift + wheel.
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pageWidth : 1
  const pixels = delta * unit
  if (!zooming) return { kind: 'pan' as const, left: pixels }
  const factor = Math.exp(-Math.max(-120, Math.min(120, pixels)) * 0.0025)
  return { kind: 'zoom' as const, zoom: Math.min(8, Math.max(0.25, zoom * factor)) }
}

export function canvasKeyPan(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>) {
  if (!event.shiftKey || !event.altKey || event.ctrlKey || event.metaKey) return null
  switch (event.key) {
    case 'ArrowLeft': return { left: -64, top: 0 }
    case 'ArrowRight': return { left: 64, top: 0 }
    case 'ArrowUp': return { left: 0, top: -64 }
    case 'ArrowDown': return { left: 0, top: 64 }
    default: return null
  }
}
