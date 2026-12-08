import type { CSSProperties } from 'react'
import type { StudioDoc, StudioElement, StudioPage } from './model'

/**
 * How Studio pages look, shared by the editor, present mode and the HTML and
 * EPUB exports: element styles (sized against the page with container query
 * units, so a page looks identical at any size) and the CSS for entrance
 * effects and page transitions.
 */

/** A length in page pixels, as a share of the page's width. */
export const cqw = (px: number, doc: StudioDoc) => `${((px / doc.size.width) * 100).toFixed(4)}cqw`

export function elementBoxStyle(element: StudioElement): CSSProperties {
  return {
    position: 'absolute',
    left: `${element.x}%`,
    top: `${element.y}%`,
    width: `${element.w}%`,
    height: `${element.h}%`,
    transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
    opacity: element.opacity,
  }
}

export function animationStyle(element: StudioElement): CSSProperties {
  return { ['--d' as string]: `${element.animation.duration}s`, ['--l' as string]: `${element.animation.delay}s` } as CSSProperties
}

export function elementContentStyle(element: StudioElement, doc: StudioDoc): CSSProperties {
  const s = element.style
  const frame: CSSProperties = {
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    borderRadius: element.type === 'shape' && element.shape === 'ellipse' ? '50%' : cqw(s.radius, doc),
    border: s.borderWidth ? `${cqw(s.borderWidth, doc)} solid ${s.borderColor}` : undefined,
    boxShadow: s.shadow ? `0 ${cqw(14, doc)} ${cqw(40, doc)} rgba(0,0,0,0.28)` : undefined,
    overflow: 'hidden',
  }
  if (element.type === 'text') {
    return {
      ...frame,
      display: 'flex',
      flexDirection: 'column',
      justifyContent: s.valign === 'top' ? 'flex-start' : s.valign === 'bottom' ? 'flex-end' : 'center',
      padding: cqw(s.padding, doc),
      background: s.fill || undefined,
      color: s.color,
      fontFamily: `"${s.font}", system-ui, sans-serif`,
      fontSize: cqw(s.size, doc),
      fontWeight: s.weight,
      fontStyle: s.italic ? 'italic' : undefined,
      textDecoration: s.underline ? 'underline' : undefined,
      textAlign: s.align,
      lineHeight: s.lineHeight,
      letterSpacing: s.letterSpacing ? cqw(s.letterSpacing, doc) : undefined,
      whiteSpace: 'pre-wrap',
      overflowWrap: 'break-word',
      overflow: 'visible',
    }
  }
  if (element.type === 'shape') {
    if (element.shape === 'line') return { width: '100%', height: '50%', borderBottom: `${cqw(Math.max(2, s.borderWidth || 6), doc)} solid ${s.fill || s.borderColor}` }
    return { ...frame, background: s.fill || 'transparent' }
  }
  if (element.type === 'audio') {
    return { ...frame, display: 'flex', alignItems: 'center', gap: cqw(16, doc), padding: `0 ${cqw(22, doc)}`, background: s.fill || 'rgba(15,21,19,0.92)', borderRadius: cqw(Math.max(s.radius, 999), doc), color: '#fff', fontFamily: `"${s.font}", system-ui, sans-serif`, fontSize: cqw(30, doc) }
  }
  return { ...frame, objectFit: s.fit, display: 'block', background: element.type === 'video' ? '#000' : undefined }
}

export function pageBackgroundStyle(page: StudioPage, imageUrl?: string | null): CSSProperties {
  const b = page.background
  const layers: string[] = []
  if (imageUrl) {
    if (b.dim > 0) layers.push(`linear-gradient(rgba(0,0,0,${b.dim}), rgba(0,0,0,${b.dim}))`)
    layers.push(`url("${imageUrl}") center / cover no-repeat`)
  }
  if (b.gradient) layers.push(`linear-gradient(${b.gradient.angle}deg, ${b.gradient.from}, ${b.gradient.to})`)
  return { background: layers.length ? `${layers.join(', ')}, ${b.color}` : b.color }
}

/** React-style properties as a CSS declaration string (for exported HTML). */
export function toCssText(style: CSSProperties) {
  return Object.entries(style)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${key.startsWith('--') ? key : key.replace(/[A-Z]/g, char => `-${char.toLowerCase()}`)}:${value}`)
    .join(';')
}

/** Entrance effects (.sp-fx-*) and page transitions (.sp-tr-*-in / -out). */
export const STUDIO_CSS = `
.sp-page{position:relative;overflow:hidden;container-type:inline-size;width:100%;height:100%}
.sp-el{position:absolute;box-sizing:border-box}
.sp-anim{width:100%;height:100%}
.sp-play .sp-anim{animation-duration:var(--d,.7s);animation-delay:var(--l,0s);animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.8,.2,1)}
.sp-play .sp-fx-fade{animation-name:sp-fade}
.sp-play .sp-fx-rise{animation-name:sp-rise}
.sp-play .sp-fx-drop{animation-name:sp-drop}
.sp-play .sp-fx-slide-left{animation-name:sp-slide-left}
.sp-play .sp-fx-slide-right{animation-name:sp-slide-right}
.sp-play .sp-fx-zoom-in{animation-name:sp-zoom-in}
.sp-play .sp-fx-zoom-out{animation-name:sp-zoom-out}
.sp-play .sp-fx-pop{animation-name:sp-pop;animation-timing-function:cubic-bezier(.34,1.56,.64,1)}
.sp-play .sp-fx-blur-in{animation-name:sp-blur-in}
.sp-play .sp-fx-rotate-in{animation-name:sp-rotate-in}
.sp-play .sp-fx-flip-in{animation-name:sp-flip-in}
.sp-play .sp-fx-wipe-in{animation-name:sp-wipe-in;animation-timing-function:cubic-bezier(.65,0,.35,1)}
.sp-play .sp-fx-bounce{animation-name:sp-bounce;animation-timing-function:linear}
.sp-play .sp-fx-typewriter{animation-name:sp-wipe-in;animation-timing-function:steps(28,end)}
@keyframes sp-fade{from{opacity:0}}
@keyframes sp-rise{from{opacity:0;transform:translateY(12%)}}
@keyframes sp-drop{from{opacity:0;transform:translateY(-14%)}}
@keyframes sp-slide-left{from{opacity:0;transform:translateX(14%)}}
@keyframes sp-slide-right{from{opacity:0;transform:translateX(-14%)}}
@keyframes sp-zoom-in{from{opacity:0;transform:scale(.6)}}
@keyframes sp-zoom-out{from{opacity:0;transform:scale(1.35)}}
@keyframes sp-pop{from{opacity:0;transform:scale(.4)}}
@keyframes sp-blur-in{from{opacity:0;filter:blur(18px)}}
@keyframes sp-rotate-in{from{opacity:0;transform:rotate(-140deg) scale(.4)}}
@keyframes sp-flip-in{from{opacity:0;transform:perspective(900px) rotateX(80deg)}}
@keyframes sp-wipe-in{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes sp-bounce{0%{opacity:0;transform:translateY(-40%)}40%{opacity:1;transform:translateY(0)}60%{transform:translateY(-10%)}80%{transform:translateY(0)}90%{transform:translateY(-3%)}100%{transform:translateY(0)}}
.sp-stage{position:relative;perspective:1600px;overflow:hidden}
.sp-layer{position:absolute;inset:0;animation-duration:var(--td,.7s);animation-fill-mode:both;animation-timing-function:cubic-bezier(.65,0,.35,1);backface-visibility:hidden}
.sp-tr-fade-in{animation-name:sp-t-fade-in}.sp-tr-fade-out{animation-name:sp-t-fade-out}
.sp-tr-slide-in{animation-name:sp-t-slide-in}.sp-tr-slide-out{animation-name:sp-t-slide-out}
.sp-tr-push-in{animation-name:sp-t-push-in}.sp-tr-push-out{animation-name:sp-t-push-out}
.sp-tr-cover-in{animation-name:sp-t-cover-in}.sp-tr-cover-out{animation-name:sp-t-hold}
.sp-tr-zoom-in{animation-name:sp-t-zoom-in}.sp-tr-zoom-out{animation-name:sp-t-zoom-out}
.sp-tr-flip-in{animation-name:sp-t-flip-in}.sp-tr-flip-out{animation-name:sp-t-flip-out}
.sp-tr-cube-in{animation-name:sp-t-cube-in;transform-origin:0 50%}.sp-tr-cube-out{animation-name:sp-t-cube-out;transform-origin:100% 50%}
.sp-tr-page-turn-in{animation-name:sp-t-hold}.sp-tr-page-turn-out{animation-name:sp-t-turn;transform-origin:0 50%;z-index:2;box-shadow:0 0 60px rgba(0,0,0,.45)}
.sp-tr-blur-in{animation-name:sp-t-blur-in}.sp-tr-blur-out{animation-name:sp-t-blur-out}
.sp-tr-wipe-in{animation-name:sp-t-wipe-in;z-index:2}.sp-tr-wipe-out{animation-name:sp-t-hold}
.sp-tr-iris-in{animation-name:sp-t-iris-in;z-index:2}.sp-tr-iris-out{animation-name:sp-t-hold}
@keyframes sp-t-hold{from{opacity:1}to{opacity:1}}
@keyframes sp-t-fade-in{from{opacity:0}}@keyframes sp-t-fade-out{to{opacity:0}}
@keyframes sp-t-slide-in{from{transform:translateX(100%)}}@keyframes sp-t-slide-out{to{transform:translateX(-30%);opacity:.3}}
@keyframes sp-t-push-in{from{transform:translateX(100%)}}@keyframes sp-t-push-out{to{transform:translateX(-100%)}}
@keyframes sp-t-cover-in{from{transform:translateY(100%)}}
@keyframes sp-t-zoom-in{from{transform:scale(.55);opacity:0}}@keyframes sp-t-zoom-out{to{transform:scale(1.4);opacity:0}}
@keyframes sp-t-flip-in{0%,50%{transform:rotateY(-90deg)}100%{transform:rotateY(0)}}@keyframes sp-t-flip-out{0%{transform:rotateY(0)}50%,100%{transform:rotateY(90deg)}}
@keyframes sp-t-cube-in{from{transform:translateX(100%) rotateY(90deg)}}@keyframes sp-t-cube-out{to{transform:translateX(-100%) rotateY(-90deg)}}
@keyframes sp-t-turn{to{transform:rotateY(-110deg);opacity:.2}}
@keyframes sp-t-blur-in{from{filter:blur(24px);opacity:0}}@keyframes sp-t-blur-out{to{filter:blur(24px);opacity:0}}
@keyframes sp-t-wipe-in{from{clip-path:inset(0 0 0 100%)}to{clip-path:inset(0 0 0 0)}}
@keyframes sp-t-iris-in{from{clip-path:circle(0% at 50% 50%)}to{clip-path:circle(75% at 50% 50%)}}
@media (prefers-reduced-motion: reduce){.sp-play .sp-anim,.sp-layer{animation-duration:.01s!important;animation-delay:0s!important}}
`
