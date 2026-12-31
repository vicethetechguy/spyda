import { activeWord } from './captions'
import { TITLE_DEFAULTS, titleFrame, type Title } from './timeline'
import { drawLook, splitGlyphs, titleLook, type Glyph } from './title-looks'

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Word-wraps each paragraph of `text` at `width` with the context's current font. */
function wrapText(context: CanvasRenderingContext2D, text: string, width: number) {
  const out: Array<{ text: string; paragraph: number }> = []
  text.split('\n').forEach((paragraph, index) => {
    const words = paragraph.split(/(\s+)/).filter(Boolean)
    let line = ''
    for (const word of words) {
      const candidate = line + word
      if (line.trim() && context.measureText(candidate.trimEnd()).width > width) {
        out.push({ text: line.trimEnd(), paragraph: index })
        line = word.trimStart()
      } else line = candidate
    }
    out.push({ text: line.trimEnd(), paragraph: index })
  })
  return out
}

type Frame = NonNullable<ReturnType<typeof titleFrame>>

/** Sets the title's font, wraps its words and works out where the block sits. */
function placeTitle(context: CanvasRenderingContext2D, title: Title, frame: Frame, W: number, H: number) {
  const look = titleLook(title.look)
  // A premium style moves its own letters, so the block itself keeps still.
  const size = title.size * H * (look ? 1 : frame.scale)
  context.font = `${title.italic ? 'italic ' : ''}${title.weight} ${size}px "${title.font}", sans-serif`
  ;(context as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${title.letterSpacing * size}px`
  context.textBaseline = 'middle'
  const speaker = title.caption ? title.speaker?.trim() : ''
  const translation = title.caption ? title.translation?.trim() : ''
  const main = title.uppercase ? title.text.toUpperCase() : title.text
  const prefix = speaker ? speaker + ' · ' : ''
  const text = prefix + main + (translation ? '\n' + translation : '')
  const lines = wrapText(context, text, Math.max(size * 2, title.maxWidth * W))
  const lineGap = size * title.lineHeight
  const paragraphGap = size * title.paragraphSpacing
  const paragraphs = lines.length ? lines[lines.length - 1].paragraph : 0
  const height = lines.length * lineGap + paragraphs * paragraphGap
  const widest = Math.max(1, ...lines.map(line => context.measureText(line.text).width))
  const cx = (title.x + (look ? 0 : frame.dx)) * W
  const centreY = (title.y + (look ? 0 : frame.dy)) * H
  const cy = title.caption ? clamp(centreY, height / 2 + size * 0.4, H - height / 2 - size * 0.4) : centreY
  const padX = size * 0.45, padY = size * 0.25
  // Keep the block (and its pill) inside a small safe margin of the frame.
  const margin = W * 0.04 + (title.background ? padX : 0)
  const left = !title.free && widest + margin * 2 <= W ? clamp(cx - widest / 2, margin, W - margin - widest) : cx - widest / 2
  /** The middle of the words as drawn, which the title turns about. */
  const middle = look || title.caption || title.align !== 'center' ? left + widest / 2 : cx
  return { look, size, main, prefix, text, lines, lineGap, paragraphGap, height, widest, cx, cy, left, middle, padX, padY }
}

/** Where a title sits once it has arrived, as shares of the frame: what you take hold of on the picture. */
export function titleBounds(context: CanvasRenderingContext2D, raw: Title, W: number, H: number) {
  const title = { ...TITLE_DEFAULTS, ...raw }
  context.save()
  const { size, height, widest, cy, middle, padX, padY } = placeTitle(context, title, { opacity: 1, dx: 0, dy: 0, scale: 1, reveal: 1 }, W, H)
  context.restore()
  const edge = title.background ? 1 : 0.35
  return { x: middle / W, y: cy / H, width: (widest + padX * 2 * edge) / W, height: Math.max(size, height + padY * 2 * (title.background ? 1 : 0)) / H, rotate: title.rotate ?? 0 }
}

/** Draws a title onto the output at its frame of animation. */
export function drawTitle(context: CanvasRenderingContext2D, raw: Title, t: number, W: number, H: number) {
  const title = { ...TITLE_DEFAULTS, ...raw }
  const frame = titleFrame(title, t)
  if (!frame || frame.opacity <= 0.001) return
  context.save()
  const { look, size, main, prefix, text, lines, lineGap, paragraphGap, height, widest, cx, cy, left, middle, padX, padY } = placeTitle(context, title, frame, W, H)
  context.globalAlpha = look ? 1 : frame.opacity
  if (title.rotate) { context.translate(middle, cy); context.rotate((title.rotate * Math.PI) / 180); context.translate(-middle, -cy) }
  const word = title.caption && title.captionMode && title.captionMode !== 'plain' ? activeWord(title, t) : -1
  let tokenIndex = -(prefix.match(/\S+/g)?.length ?? 0)
  // Typewriter: reveal characters across the wrapped lines.
  let budget = Math.ceil(text.replace(/\n/g, '').length * frame.reveal)
  const shown = lines.map(line => { const part = line.text.slice(0, Math.max(0, budget)); budget -= line.text.length; return { ...line, text: part } })
  if (title.background) {
    context.fillStyle = title.backgroundColor
    context.globalAlpha = frame.opacity * 0.62
    context.beginPath()
    context.roundRect(left - padX, cy - height / 2 - padY, widest + padX * 2, height + padY * 2, size * 0.3)
    context.fill()
    context.globalAlpha = frame.opacity
  }
  if (look) {
    context.globalAlpha = 1
    context.textAlign = 'left'
    const glyphs: Glyph[] = []
    let y = cy - height / 2 + lineGap / 2
    lines.forEach((line, index) => {
      if (index > 0 && line.paragraph !== lines[index - 1].paragraph) y += paragraphGap
      const width = context.measureText(line.text).width
      const from = title.align === 'left' ? left : title.align === 'right' ? left + widest - width : left + (widest - width) / 2
      let before = ''
      for (const part of splitGlyphs(line.text)) {
        // Measured along the line, so letters keep their kerning.
        const x = context.measureText(before).width
        before += part
        glyphs.push({ text: part, x: from + x, y, width: context.measureText(before).width - x, index: glyphs.length, line: index })
      }
      y += lineGap
    })
    drawLook(context, look.id, {
      glyphs, left, middle: cy, width: widest, height, size, t: t - title.start, rest: title.start + title.duration - t,
      color: title.color, accent: title.accent ?? look.patch.accent,
    })
    context.restore()
    return
  }
  context.textAlign = title.align
  const anchor = title.align === 'left' ? left : title.align === 'right' ? left + widest : title.caption ? left + widest / 2 : cx
  let y = cy - height / 2 + lineGap / 2
  shown.forEach((line, index) => {
    if (index > 0 && line.paragraph !== shown[index - 1].paragraph) y += paragraphGap
    const spans = word >= 0 && line.paragraph < main.split('\n').length ? [...line.text.matchAll(/\S+/gu)] : []
    const current = spans[word - tokenIndex]
    const hidden = title.captionMode === 'reveal' ? spans[Math.max(0, word - tokenIndex + 1)] : undefined
    tokenIndex += spans.length
    const visible = hidden ? line.text.slice(0, hidden.index) : line.text
    // Anchor partially revealed text to the complete line so words never shift.
    const width = context.measureText(line.text).width
    const origin = title.align === 'left' ? anchor : title.align === 'right' ? anchor - width : anchor - width / 2
    context.textAlign = 'left'
    if (title.outlineWidth > 0) {
      context.save()
      context.strokeStyle = title.outlineColor
      context.lineWidth = title.outlineWidth * size * 2
      context.lineJoin = 'round'
      context.strokeText(visible, origin, y)
      context.restore()
    }
    if (title.shadow) { context.shadowColor = 'rgba(0,0,0,0.45)'; context.shadowBlur = size * 0.15; context.shadowOffsetY = size * 0.03 }
    context.fillStyle = title.color
    context.fillText(visible, origin, y)
    if (current && title.captionMode === 'highlight') {
      context.shadowColor = 'transparent'
      context.fillStyle = title.accent ?? '#9dfab0'
      context.fillText(current[0], origin + context.measureText(line.text.slice(0, current.index)).width, y)
    }
    context.shadowColor = 'transparent'
    y += lineGap
  })
  context.restore()
}
