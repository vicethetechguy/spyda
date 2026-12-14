/**
 * Spyda AI in Sheets. The workbook goes out as its filled cells, operations
 * come back, and each is checked here: unknown sheets, bad addresses and bad
 * style values are skipped, the grid grows to fit what Spyda writes, and the
 * whole request becomes one new workbook (one undo step).
 */

import { addr, colIndex, makeSheet, parseAddr, type Cell, type CellStyle, type NumFmt, type Sheet, type Workbook } from './sheet-engine'

const MAX_CELLS_SENT = 4000
const MAX_ROWS = 10000
const MAX_COLS = 200
const HEX = /^#[0-9a-f]{6}$/i
const FORMATS = new Set<NumFmt>(['auto', 'number', 'currency', 'percent', 'date', 'text'])

type Range = { r0: number; c0: number; r1: number; c1: number }

/** "A1:C4", "B2" or "A:C" (whole columns, within the sheet's rows). */
export function parseRange(text: unknown, sheet: Sheet): Range | null {
  if (typeof text !== 'string') return null
  const [a, b = a] = text.trim().split(':')
  const columns = /^[A-Za-z]{1,3}$/
  if (columns.test(a) && columns.test(b)) {
    const c0 = colIndex(a), c1 = colIndex(b)
    return { r0: 0, c0: Math.min(c0, c1), r1: sheet.rows - 1, c1: Math.max(c0, c1) }
  }
  const start = parseAddr(a), end = parseAddr(b)
  if (!start || !end) return null
  return { r0: Math.min(start.row, end.row), c0: Math.min(start.col, end.col), r1: Math.max(start.row, end.row), c1: Math.max(start.col, end.col) }
}

/** The workbook as Spyda AI reads it. */
export function describeWorkbook(book: Workbook, activeIndex: number, selection: string) {
  let budget = MAX_CELLS_SENT
  return {
    activeSheet: book.sheets[activeIndex]?.id,
    selection,
    sheets: book.sheets.map(sheet => {
      const cells: Record<string, string> = {}
      const styles: Record<string, CellStyle> = {}
      let truncated = false
      for (const [key, cell] of Object.entries(sheet.cells)) {
        if (budget <= 0) { truncated = true; break }
        budget--
        if (cell.v !== '') cells[key] = cell.v
        if (cell.s && Object.keys(cell.s).length) styles[key] = cell.s
      }
      return {
        id: sheet.id,
        name: sheet.name,
        ...(sheet.frozenRows ? { frozenRows: sheet.frozenRows } : {}),
        cells,
        ...(Object.keys(styles).length ? { styles } : {}),
        ...(truncated ? { note: 'More cells exist than are shown.' } : {}),
      }
    }),
  }
}

type Operation = Record<string, unknown>
const isObject = (value: unknown): value is Operation => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

function readStyle(raw: unknown): CellStyle | null {
  if (!isObject(raw)) return null
  const style: CellStyle = {}
  for (const flag of ['b', 'i', 'u', 's', 'wrap'] as const) if (typeof raw[flag] === 'boolean') style[flag] = raw[flag] as boolean
  if (typeof raw.color === 'string' && HEX.test(raw.color)) style.color = raw.color.toUpperCase()
  if (typeof raw.fill === 'string' && HEX.test(raw.fill)) style.fill = raw.fill.toUpperCase()
  if (raw.align === 'left' || raw.align === 'center' || raw.align === 'right') style.align = raw.align
  if (typeof raw.fmt === 'string' && FORMATS.has(raw.fmt as NumFmt)) style.fmt = raw.fmt as NumFmt
  if (typeof raw.dp === 'number' && raw.dp >= 0 && raw.dp <= 10) style.dp = Math.round(raw.dp)
  if (typeof raw.cur === 'string' && raw.cur.length <= 4) style.cur = raw.cur
  if (typeof raw.size === 'number' && raw.size >= 6 && raw.size <= 48) style.size = Math.round(raw.size)
  return Object.keys(style).length ? style : null
}

/** Validates and applies Spyda AI's operations; the input workbook is never changed. */
export function applySheetOperations(book: Workbook, activeIndex: number, operations: unknown[]) {
  const sheets = book.sheets.map(sheet => ({ ...sheet, cells: { ...sheet.cells }, colWidths: { ...sheet.colWidths } }))
  const refs = new Map<string, string>()
  let applied = 0
  let skipped = 0
  const find = (value: unknown) => {
    if (value === undefined || value === null || value === '') return sheets[Math.min(activeIndex, sheets.length - 1)]
    const id = typeof value === 'string' ? refs.get(value) ?? value : ''
    return sheets.find(sheet => sheet.id === id) ?? sheets.find(sheet => sheet.name.toLowerCase() === id.toLowerCase()) ?? null
  }
  const grow = (sheet: Sheet, row: number, col: number) => {
    if (row >= sheet.rows) sheet.rows = Math.min(MAX_ROWS, Math.max(sheet.rows, row + 20))
    if (col >= sheet.cols) sheet.cols = Math.min(MAX_COLS, Math.max(sheet.cols, col + 2))
  }

  for (const raw of operations) {
    if (!isObject(raw)) { skipped++; continue }
    const sheet = raw.op === 'addSheet' ? null : find(raw.sheet)
    switch (raw.op) {
      case 'set': {
        if (!sheet || !isObject(raw.cells)) { skipped++; break }
        let wrote = 0
        for (const [key, value] of Object.entries(raw.cells)) {
          const at = parseAddr(key)
          if (!at || at.row >= MAX_ROWS || at.col >= MAX_COLS || (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean' && value !== null)) continue
          const text = value === null ? '' : String(value).slice(0, 5000)
          const name = addr(at.row, at.col)
          const existing = sheet.cells[name]
          if (text === '' && !existing?.s) delete sheet.cells[name]
          else sheet.cells[name] = existing?.s ? { v: text, s: existing.s } : { v: text }
          grow(sheet, at.row, at.col)
          wrote++
        }
        if (wrote) applied++
        else skipped++
        break
      }
      case 'style':
      case 'clear': {
        const range = sheet ? parseRange(raw.range, sheet) : null
        const style = raw.op === 'style' ? readStyle(raw.style) : null
        if (!sheet || !range || (raw.op === 'style' && !style) || (range.r1 - range.r0 + 1) * (range.c1 - range.c0 + 1) > 50000) { skipped++; break }
        for (let r = range.r0; r <= range.r1; r++) {
          for (let c = range.c0; c <= range.c1; c++) {
            const key = addr(r, c)
            if (raw.op === 'clear') { delete sheet.cells[key]; continue }
            const cell: Cell = sheet.cells[key] ?? { v: '' }
            sheet.cells[key] = { ...cell, s: { ...cell.s, ...style } }
            grow(sheet, r, c)
          }
        }
        applied++
        break
      }
      case 'width': {
        const col = typeof raw.col === 'string' && /^[A-Za-z]{1,3}$/.test(raw.col) ? colIndex(raw.col) : -1
        const width = typeof raw.width === 'number' ? Math.round(Math.min(600, Math.max(40, raw.width))) : NaN
        if (!sheet || col < 0 || col >= MAX_COLS || !Number.isFinite(width)) { skipped++; break }
        sheet.colWidths[col] = width
        grow(sheet, 0, col)
        applied++
        break
      }
      case 'freeze': {
        const rows = typeof raw.rows === 'number' ? Math.round(Math.min(20, Math.max(0, raw.rows))) : NaN
        if (!sheet || !Number.isFinite(rows)) { skipped++; break }
        sheet.frozenRows = rows
        applied++
        break
      }
      case 'addSheet': {
        if (sheets.length >= 50) { skipped++; break }
        const wanted = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 60) : `Sheet${sheets.length + 1}`
        let name = wanted
        for (let n = 2; sheets.some(other => other.name.toLowerCase() === name.toLowerCase()); n++) name = `${wanted} ${n}`
        const added = makeSheet(name)
        sheets.push({ ...added, cells: { ...added.cells }, colWidths: { ...added.colWidths } })
        if (typeof raw.ref === 'string') refs.set(raw.ref, added.id)
        applied++
        break
      }
      default:
        skipped++
    }
  }

  const firstAdded = refs.size ? sheets.findIndex(sheet => sheet.id === [...refs.values()][0]) : -1
  return { book: applied ? { ...book, sheets } : book, applied, skipped, firstAdded }
}
