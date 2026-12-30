import { useEffect, useRef, type ElementType } from 'react'

/**
 * An icon drawn as a string of small lights. The lights gather into shape when
 * it comes into view, twinkle, and part around the mouse.
 */
export default function DotIcon({ icon: Icon, className = '' }: { icon: ElementType; className?: string }) {
  const source = useRef<HTMLSpanElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    const svg = source.current?.querySelector('svg')
    if (!canvas || !context || !svg) return
    const box = svg.viewBox.baseVal
    const size = box?.width || 24
    const shapes = [...svg.querySelectorAll<SVGGeometryElement>('path,circle,rect,line,ellipse,polyline,polygon')]
    const lengths = shapes.map(shape => shape.getTotalLength())
    const total = lengths.reduce((sum, length) => sum + length, 0)
    const gap = Math.max(size / 70, total / 420)
    const dots: Array<{ x: number; y: number; fx: number; fy: number; phase: number; big: number }> = []
    shapes.forEach((shape, i) => {
      const count = Math.max(1, Math.round(lengths[i] / gap))
      for (let j = 0; j < count; j++) {
        const point = shape.getPointAtLength((j / count) * lengths[i])
        const n = dots.length
        const angle = n * 2.399
        dots.push({ x: point.x / size, y: point.y / size, fx: 0.5 + Math.cos(angle) * (0.3 + (n % 7) * 0.05), fy: 0.5 + Math.sin(angle) * (0.3 + (n % 5) * 0.07), phase: (n * 1.7) % 6.28, big: n % 11 === 0 ? 1.7 : 1 })
      }
    })

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const mouse = { x: -9, y: -9 }
    let frame = 0, visible = false, started = 0, last = 0
    const paint = (now: number) => {
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      const width = Math.round(canvas.clientWidth * ratio)
      if (!width) return
      if (canvas.width !== width) { canvas.width = width; canvas.height = width }
      context.clearRect(0, 0, width, width)
      context.fillStyle = getComputedStyle(canvas).color
      const t = (now - started) / 1000
      dots.forEach((dot, i) => {
        const p = reduced ? 1 : Math.max(0, Math.min(1, (t - (i / dots.length) * 0.5) / 1.1))
        const ease = 1 - (1 - p) ** 4
        let x = dot.fx + (dot.x - dot.fx) * ease, y = dot.fy + (dot.y - dot.fy) * ease
        const dx = x - mouse.x, dy = y - mouse.y, far = Math.hypot(dx, dy)
        if (far < 0.16) { const push = (0.16 - far) * 0.55 / Math.max(far, 0.01); x += dx * push; y += dy * push }
        const glow = reduced ? 0.8 : 0.42 + 0.5 * Math.max(0, Math.sin(now / 700 + dot.phase)) ** 3
        context.globalAlpha = p * glow
        const r = (width / 230) * dot.big
        context.beginPath()
        context.arc((0.08 + x * 0.84) * width, (0.08 + y * 0.84) * width, r, 0, 6.29)
        context.fill()
      })
    }
    const loop = (now: number) => {
      if (now - last > 30) { last = now; paint(now) }
      frame = visible && !reduced ? requestAnimationFrame(loop) : 0
    }
    const seen = new IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting
      if (!visible) return
      if (!started) started = performance.now()
      if (!frame) frame = requestAnimationFrame(loop)
    }, { threshold: 0.2 })
    seen.observe(canvas)
    const move = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      mouse.x = ((event.clientX - rect.left) / rect.width - 0.08) / 0.84
      mouse.y = ((event.clientY - rect.top) / rect.height - 0.08) / 0.84
    }
    const leave = () => { mouse.x = mouse.y = -9 }
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerleave', leave)
    return () => { cancelAnimationFrame(frame); seen.disconnect(); canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerleave', leave) }
  }, [])

  return (
    <div aria-hidden="true" className={`relative aspect-square ${className}`}>
      <span ref={source} className="pointer-events-none absolute h-6 w-6 opacity-0"><Icon /></span>
      <canvas ref={canvasRef} className="block h-full w-full text-white" />
    </div>
  )
}
