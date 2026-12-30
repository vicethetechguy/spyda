import { useEffect, useRef, type RefObject } from 'react'
import { canRenderShader } from '../../lib/shader-support'
import { useThemeColor } from '../../lib/themes/themes'

/**
 * The hero's ring of light: silky strands circling the headline, in the theme's
 * main colour. `gone` (0..1) is how far you have scrolled through it; the ring
 * opens past the edges of the screen. A still CSS glow stands in without WebGL.
 */

const VERTEX = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uTime, uGone, uIn; uniform vec3 uTint;
out vec4 color;
float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  float wide = smoothstep(.7, 1.3, uRes.x / uRes.y);
  float r = length(p);
  vec2 d = p / max(r, 1e-4);
  float t = uTime;
  // The ring breathes and bends, so it never reads as a perfect circle.
  float bend = (noise(vec3(d * 1.3, t * .16)) - .5) * .15 + (noise(vec3(d * 2.6 + 7., t * .11)) - .5) * .05;
  float s = r + bend;
  float hole = mix(.36, .41, wide) + uGone * uGone * .7 + uGone * .5 + (1. - uIn) * .35;
  // Strands: fine across the ring, long around it.
  float a = noise(vec3(d * 1.4, s * 21. - t * .10));
  float b = noise(vec3(d * 1.9 + 3., s * 52. + t * .13));
  float c = noise(vec3(d * 2.6 - 5., s * 118. - t * .08));
  float silk = pow(a, 2.6) * 1.35 + pow(b, 2.6) * 1.05 * (.3 + a) + pow(c, 3.) * .55 * (.2 + a);
  float ring = smoothstep(hole - .015, hole + .17, s) * (1. - smoothstep(hole + .24, hole + .62, s));
  // Brightest along the long side of the screen, almost dark across the short one.
  float along = mix(abs(d.y), abs(d.x), wide);
  float side = mix(.05, 1., smoothstep(.5, .99, along));
  float light = silk * ring * side * uIn * (1. - smoothstep(.75, 1., uGone));
  vec3 deep = uTint * uTint * .5;
  vec3 pale = mix(uTint, vec3(1.), .72);
  vec3 rgb = deep * smoothstep(0., .28, light) * .8;
  rgb = mix(rgb, uTint, smoothstep(.2, .68, light));
  rgb = mix(rgb, pale, smoothstep(.68, 1.25, light));
  float alpha = clamp(max(rgb.r, max(rgb.g, rgb.b)), 0., 1.);
  color = vec4(rgb * mix(smoothstep(0., .1, alpha), 1., .3), alpha);
}`

const toUnit = (css: string) => (css.match(/[\d.]+/g) ?? ['157', '250', '176']).slice(0, 3).map(value => Number(value) / 255)

export default function LightRing({ gone }: { gone: RefObject<number> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stillRef = useRef<HTMLDivElement>(null)
  const tint = useThemeColor('#5cf67c')
  const tintRef = useRef(tint)
  tintRef.current = tint

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !canRenderShader()) return
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'low-power' })
    if (!gl) return
    const program = gl.createProgram()!
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const at = gl.getAttribLocation(program, 'p')
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
    const where = Object.fromEntries(['uRes', 'uTime', 'uGone', 'uIn', 'uTint'].map(name => [name, gl.getUniformLocation(program, name)]))

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let frame = 0, visible = true, lost = false, last = 0
    const started = performance.now()
    const paint = (now: number) => {
      const t = (now - started) / 1000
      const enter = reduced ? 1 : 1 - (1 - Math.min(1, t / 1.6)) ** 3
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(where.uRes, canvas.width, canvas.height)
      gl.uniform1f(where.uTime, reduced ? 8 : 8 + t)
      gl.uniform1f(where.uGone, gone.current ?? 0)
      gl.uniform1f(where.uIn, enter)
      gl.uniform3fv(where.uTint, toUnit(tintRef.current))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    const loop = (now: number) => {
      frame = 0
      if (!visible || lost) return
      // Slow, soft light: 40 pictures a second is plenty and keeps laptops cool.
      if (now - last > 23) { last = now; paint(now) }
      if (!reduced) frame = requestAnimationFrame(loop)
    }
    const wake = () => { if (!frame && visible && !lost) frame = requestAnimationFrame(loop) }
    const resize = () => {
      // The light is soft, so three quarters of the screen's own size looks the same.
      const scale = Math.min(1, window.devicePixelRatio || 1) * 0.75
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale))
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale))
      if (!lost) paint(performance.now())
    }
    const sizes = new ResizeObserver(resize)
    sizes.observe(canvas)
    const seen = new IntersectionObserver(entries => { visible = entries[entries.length - 1].isIntersecting; wake() })
    seen.observe(canvas)
    const onLost = (event: Event) => { event.preventDefault(); lost = true; canvas.style.opacity = '0'; if (stillRef.current) stillRef.current.style.opacity = '' }
    canvas.addEventListener('webglcontextlost', onLost)
    resize()
    canvas.style.opacity = '1'
    if (stillRef.current) stillRef.current.style.opacity = '0'
    wake()
    return () => {
      cancelAnimationFrame(frame)
      sizes.disconnect()
      seen.disconnect()
      canvas.removeEventListener('webglcontextlost', onLost)
      gl.deleteProgram(program)
    }
  }, [gone])

  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
      <div ref={stillRef} className="lp-ring-still absolute inset-0 transition-opacity duration-700" />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full opacity-0 transition-opacity duration-700" />
    </div>
  )
}
