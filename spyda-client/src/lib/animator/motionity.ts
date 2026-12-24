// Adapted from Motionity src/js/text.js animateText. See public/animator-notices.txt.
// Resolve each glyph at a specific instant instead of scheduling separate DOM animations.
export const textPresets = ['None', 'Fade in', 'Slide top', 'Slide bottom', 'Slide left', 'Slide right', 'Scale', 'Shrink', 'Typewriter'] as const
export type TextPreset = typeof textPresets[number]

export function letterPose(preset: TextPreset, index: number, length: number, backwards: boolean,
  progress: number, durationMs: number, easing: (t: number) => number) {
  const i = backwards ? length - index - 1 : index
  const interval = durationMs / Math.max(1, length)
  const type = preset === 'Typewriter'
  const delay = Math.max(0, i * interval - (type ? 0 : 100))
  const duration = type ? 20 : Math.max(20, interval)
  const t = progress >= 1 ? 1 : easing(Math.max(0, Math.min(1, (progress * durationMs - delay) / duration)))
  const offset = 20 * (1 - t)
  return {
    opacity: Math.max(0, Math.min(1, t)),
    x: preset === 'Slide left' ? offset : preset === 'Slide right' ? -offset : 0,
    y: preset === 'Slide top' ? offset : preset === 'Slide bottom' ? -offset : 0,
    scale: preset === 'Scale' ? Math.max(0,t) : preset === 'Shrink' ? 1.5 - 0.5 * t : 1,
  }
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null
export function drawAnimatedText(ctx: CanvasRenderingContext2D, lines: string[], width: number,
  height: number, preset: TextPreset, backwards: boolean, progress: number, durationMs: number,
  easing: (t: number) => number) {
  const rows = lines.map(line => segmenter
    ? Array.from(segmenter.segment(line), part => part.segment) : Array.from(line))
  const length = rows.reduce((sum, row) => sum + row.length, 0)
  let index = 0
  rows.forEach((row, line) => {
    const total = ctx.measureText(lines[line]).width
    const y = (line - (rows.length - 1) / 2) * height * 1.1
    ctx.save()
    ctx.scale(Math.min(1, width / Math.max(1, total)), 1)
    let prefix = ''
    for (const glyph of row) {
      prefix += glyph
      const x = ctx.measureText(prefix).width - (total + ctx.measureText(glyph).width) / 2
      const pose = letterPose(preset, index++, length, backwards, progress, durationMs, easing)
      ctx.save()
      ctx.globalAlpha *= pose.opacity
      ctx.translate(x + pose.x * height / 80, y + pose.y * height / 80)
      ctx.scale(pose.scale, pose.scale)
      ctx.fillText(glyph, 0, 0)
      ctx.restore()
    }
    ctx.restore()
  })
}
