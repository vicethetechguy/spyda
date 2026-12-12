type RGB = [number, number, number]
type Box = { x: number; y: number; w: number; h: number }
export type Paper = (x: number, y: number) => RGB

/** Fit a colour plane to the ring outside a text line. Ignore nearby
 * lettering in a second pass. Reject textured or discontinuous surrounds. */
export function gradientPaper(image: Pick<ImageData, 'width' | 'data'>, ring: Box, line: Box, fallback: RGB): Paper {
  const { width, data } = image
  const flat = () => fallback
  const cx = line.x + line.w / 2, cy = line.y + line.h / 2
  let model: Paper | null = null
  let total = 0
  for (let pass = 0; pass < 2; pass++) {
    let n = 0, sx = 0, sy = 0, xx = 0, xy = 0, yy = 0
    const sum = [0,0,0], rx = [0,0,0], ry = [0,0,0]
    for (let y = ring.y; y < ring.y + ring.h; y++) {
      for (let x = ring.x; x < ring.x + ring.w; x++) {
        if (x >= line.x && x < line.x + line.w && y >= line.y && y < line.y + line.h) continue
        const i = (y * width + x) * 4
        if (data[i+3] < 250) continue
        if (model) {
          const p = model(x,y)
          if (Math.hypot(p[0]-data[i], p[1]-data[i+1], p[2]-data[i+2]) > 22) continue
        }
        const u = x - cx, v = y - cy
        n++; sx += u; sy += v; xx += u*u; xy += u*v; yy += v*v
        for (let c = 0; c < 3; c++) {
          sum[c] += data[i+c]; rx[c] += data[i+c]*u; ry[c] += data[i+c]*v
        }
      }
    }
    if (!pass) total = n
    if (n < 20 || n < total * 0.8) return flat
    xx -= sx*sx/n; xy -= sx*sy/n; yy -= sy*sy/n
    const det = xx*yy - xy*xy
    if (det <= 0) return flat
    const dx: number[] = [], dy: number[] = []
    for (let c = 0; c < 3; c++) {
      const a = rx[c] - sx*sum[c]/n, b = ry[c] - sy*sum[c]/n
      dx.push((a*yy - b*xy)/det)
      dy.push((b*xx - a*xy)/det)
    }
    if (Math.hypot(...dx)*line.w + Math.hypot(...dy)*line.h < 10) return flat
    model = (x, y) => {
      const u = x - cx - sx/n, v = y - cy - sy/n
      const value = (c: number) => Math.max(0, Math.min(255, sum[c]/n + dx[c]*u + dy[c]*v))
      return [value(0), value(1), value(2)]
    }
  }
  return model ?? flat
}
