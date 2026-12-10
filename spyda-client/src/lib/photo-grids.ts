/**
 * Photo grids for the Elements library: a set of cells (fractions of the
 * grid's box) that go onto the artboard as a group of placeholder shapes.
 * Each cell then takes a photo with "Fill this shape with a photo".
 */
export type PhotoGrid = {
  id: string
  name: string
  keywords: string
  /** Width over height of the whole grid. */
  aspect: number
  /** Cells as [x, y, width, height] fractions of the grid, before the gap. */
  cells: Array<[number, number, number, number]>
}

const cols = (n: number, rows = 1) => Array.from({ length: n * rows }, (_, i) => [(i % n) / n, Math.floor(i / n) / rows, 1 / n, 1 / rows] as [number, number, number, number])

export const PHOTO_GRIDS: PhotoGrid[] = [
  { id: 'grid-2', name: 'Two side by side', keywords: 'pair before after collage', aspect: 2, cells: cols(2) },
  { id: 'grid-2-stack', name: 'Two stacked', keywords: 'pair top bottom collage', aspect: 0.8, cells: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]] },
  { id: 'grid-3', name: 'Three in a row', keywords: 'triptych strip collage', aspect: 3, cells: cols(3) },
  { id: 'grid-2x2', name: 'Four square', keywords: '2x2 quad collage', aspect: 1, cells: cols(2, 2) },
  { id: 'grid-hero-left', name: 'Feature and two', keywords: 'hero big small collage magazine', aspect: 1.5, cells: [[0, 0, 0.62, 1], [0.62, 0, 0.38, 0.5], [0.62, 0.5, 0.38, 0.5]] },
  { id: 'grid-hero-top', name: 'Banner and three', keywords: 'hero top collage menu', aspect: 1, cells: [[0, 0, 1, 0.58], [0, 0.58, 1 / 3, 0.42], [1 / 3, 0.58, 1 / 3, 0.42], [2 / 3, 0.58, 1 / 3, 0.42]] },
  { id: 'grid-3x3', name: 'Nine square', keywords: '3x3 gallery collage feed', aspect: 1, cells: cols(3, 3) },
  { id: 'grid-mosaic', name: 'Mosaic', keywords: 'masonry gallery collage', aspect: 1.2, cells: [[0, 0, 0.5, 0.6], [0, 0.6, 0.5, 0.4], [0.5, 0, 0.5, 0.35], [0.5, 0.35, 0.5, 0.65]] },
]

/**
 * Each cell's box in artboard percent, for a grid placed in `box` (percent)
 * on an artboard of `canvasW` × `canvasH` pixels, with an even pixel gap.
 */
export function gridCells(grid: PhotoGrid, box: { x: number; y: number; width: number; height: number }, canvasW: number, canvasH: number, gapPx: number) {
  const half = gapPx / 2
  return grid.cells.map(([x, y, w, h]) => {
    const left = x === 0 ? 0 : half, right = x + w >= 0.999 ? 0 : half
    const top = y === 0 ? 0 : half, bottom = y + h >= 0.999 ? 0 : half
    const px = (box.x / 100) * canvasW + x * (box.width / 100) * canvasW + left
    const py = (box.y / 100) * canvasH + y * (box.height / 100) * canvasH + top
    const pw = w * (box.width / 100) * canvasW - left - right
    const ph = h * (box.height / 100) * canvasH - top - bottom
    return { x: (px / canvasW) * 100, y: (py / canvasH) * 100, width: (Math.max(1, pw) / canvasW) * 100, height: (Math.max(1, ph) / canvasH) * 100 }
  })
}
