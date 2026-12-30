import { useEffect, useRef } from 'react'

/**
 * Ideas that drop into a pile and scatter from a fast mouse. They stay ordinary
 * buttons: before the physics loads, or with reduced motion, it is a wrapped row.
 */
export default function IdeaPit({ ideas, onPick }: { ideas: readonly string[]; onPick: (idea: string) => void }) {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const box = host.current
    if (!box || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let cancelled = false
    let cleanup = () => {}

    const drop = () => import('matter-js').then(({ default: Matter }) => {
      if (cancelled) return
      const { Bodies, Body, Composite, Engine, Sleeping } = Matter
      const pills = [...box.children] as HTMLElement[]
      const width = box.clientWidth
      const sizes = pills.map(pill => ({ w: pill.offsetWidth, h: pill.offsetHeight }))
      const area = sizes.reduce((sum, item) => sum + item.w * item.h, 0)
      const height = Math.max(box.clientHeight, Math.min(320, Math.ceil((area / width) * 2.8)))
      const engine = Engine.create({ gravity: { x: 0, y: 1 }, enableSleeping: true })
      const wall = { isStatic: true, friction: 0.4 }
      Composite.add(engine.world, [
        Bodies.rectangle(width / 2, height + 30, width * 2, 60, wall),
        Bodies.rectangle(-30, 0, 60, 4000, wall),
        Bodies.rectangle(width + 30, 0, 60, 4000, wall),
      ])
      const bodies = sizes.map(({ w, h }, i) => Bodies.rectangle(w / 2 + ((i * 137) % Math.max(1, width - w)), -24 - i * 26, w, h, {
        chamfer: { radius: h / 2 - 1 }, restitution: 0.28, friction: 0.35, frictionAir: 0.018, angle: ((i % 5) - 2) * 0.07,
      }))
      // Hard to turn, so labels stay readable instead of landing on end.
      bodies.forEach(body => Body.setInertia(body, body.inertia * 24))
      Composite.add(engine.world, bodies)
      Object.assign(box.style, { height: `${height}px`, position: 'relative', overflow: 'clip' })
      pills.forEach(pill => Object.assign(pill.style, { position: 'absolute', left: '0', top: '0' }))
      const draw = () => bodies.forEach((body, i) => {
        pills[i].style.transform = `translate(${body.position.x - sizes[i].w / 2}px, ${body.position.y - sizes[i].h / 2}px) rotate(${body.angle}rad)`
      })

      const STEP = 1000 / 60
      let frame = 0, visible = true, last = performance.now()
      const loop = (now: number) => {
        // Small fixed steps keep the pile steady; slow frames catch up.
        let owed = Math.min(1000, now - last)
        for (; owed >= STEP; owed -= STEP) Engine.update(engine, STEP)
        last = now - owed
        draw()
        frame = visible && bodies.some(body => !body.isSleeping) ? requestAnimationFrame(loop) : 0
      }
      const wake = () => { if (!frame && visible) { last = performance.now(); frame = requestAnimationFrame(loop) } }
      // Only a fast sweep scatters the pile, so aiming at one never pushes it away.
      const push = (event: PointerEvent) => {
        if (event.pointerType !== 'mouse' || Math.hypot(event.movementX, event.movementY) < 14) return
        const rect = box.getBoundingClientRect()
        const x = event.clientX - rect.left, y = event.clientY - rect.top
        for (const body of bodies) {
          if (Math.hypot(body.position.x - x, body.position.y - y) > 90) continue
          Sleeping.set(body, false)
          Body.setVelocity(body, { x: Math.max(-7, Math.min(7, event.movementX * 0.25)), y: -5 })
        }
        wake()
      }
      box.addEventListener('pointermove', push, { passive: true })
      const watch = new IntersectionObserver(entries => { visible = entries[entries.length - 1].isIntersecting; wake() })
      watch.observe(box)
      draw()
      wake()
      const reset = () => {
        cancelAnimationFrame(frame)
        box.removeEventListener('pointermove', push)
        watch.disconnect()
        sizesWatch.disconnect()
        Engine.clear(engine)
        box.removeAttribute('style')
        pills.forEach(pill => pill.removeAttribute('style'))
      }
      // A new width would leave pills outside the walls: back to the plain row.
      const sizesWatch = new ResizeObserver(() => { if (Math.abs(box.clientWidth - width) > 2) reset() })
      sizesWatch.observe(box)
      cleanup = reset
    }).catch(() => { /* the plain row stays */ })

    const near = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      near.disconnect()
      void drop()
    }, { rootMargin: '-60px' })
    near.observe(box)
    return () => { cancelled = true; near.disconnect(); cleanup() }
  }, [])

  return (
    <div ref={host} className="flex flex-wrap justify-center gap-2">
      {ideas.map(idea => (
        <button key={idea} type="button" onClick={() => onPick(idea)} className="select-none whitespace-nowrap rounded-full bg-background px-4 py-2 text-[13px] font-medium tracking-tight text-white transition-colors hover:bg-primary hover:text-primary-foreground">{idea}</button>
      ))}
    </div>
  )
}
