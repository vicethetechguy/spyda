import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ChevronDown, Copy, LogOut, Loader2, PaintRoller, Pen, Plus, Redo2, SortVertical, Star, TextBold, TextItalic, TextStrike, TextUnderline, Trash2, Undo2,
} from '../components/ui/icons'
import SpydaSelect from '../components/ui/SpydaSelect'
import { ColorSwatch } from '../components/ui/ColorPicker'
import { useDownload } from '../components/DownloadProvider'
import { AppMark, Dialog, NameDialog, PopMenu, SaveState, buttonClass, type MenuEntry } from '../components/drive/DriveUI'
import { getItem, markOpened, readSheetData, updateItem, writeSheetData, type DriveItem } from '../lib/drive/store'
import {
  DEFAULT_COL_WIDTH, Evaluator, FUNCTION_NAMES, ROW_HEIGHT, addr, changeStructure, colName, formatValue, isErrorValue, makeSheet, makeWorkbook, parseAddr,
  parseCSV, parseLiteral, renameSheet, shiftFormula, toCSV, usedCols, usedRows,
  type Cell, type CellStyle, type NumFmt, type Sheet, type Workbook,
} from '../lib/drive/sheet-engine'
import { workbookToXlsx } from '../lib/drive/office'
import { gridPreview } from '../lib/drive/actions'
import { ToolAssistButton, ToolAssistPanel, skippedNote, useToolAssist } from '../components/assist/ToolAssist'
import type { AssistCopy } from '../components/editor/AssistPanel'
import { applySheetOperations, describeWorkbook } from '../lib/drive/sheet-assist'
import { requestToolAssist } from '../lib/chat'
import { spydaRequestHeaders } from '../lib/spyda-api'
import { pickedModel } from '../lib/ai-models'

const ASSIST_COPY: AssistCopy = {
  title: 'Build sheets with Spyda AI',
  blankIntro: 'Tell Spyda what you need to track or work out and it builds the sheet with live formulas.',
  editIntro: 'Ask for totals, new tables, clean-ups or what the data says. Undo reverses each change.',
  blankIdeas: [
    'Build a monthly budget for ',
    'Make a sales tracker for ',
    'Create an invoice template for ',
    'Build a table from @',
    'Plan a project timeline for ',
  ],
  editIdeas: [
    'Add totals and averages under each column',
    'Make this table look clean and professional',
    'Add a column that calculates the profit',
    'Summarise this data on a new sheet',
    'What stands out in this data?',
  ],
  blankPlaceholder: 'What should this spreadsheet do?',
  editPlaceholder: 'Ask Spyda to build, calculate or tidy…',
  busy: 'Spyda is working on your sheet…',
}

/**
 * Spyda Sheets: a spreadsheet with formulas (SUM, IF, VLOOKUP and friends),
 * cell formats, colours, several sheets, copy and paste with Excel and
 * Google Sheets, a fill handle, sorting and downloads as Excel or CSV.
 */

const HEADER_W = 46
const HEADER_H = 24
const MAX_UNDO = 100

type Pos = { r: number; c: number }
type Selection = { anchor: Pos; focus: Pos }
type Editing = { r: number; c: number; draft: string; caret?: number; origin: 'cell' | 'bar' }

const rangeOf = (sel: Selection) => ({ r1: Math.min(sel.anchor.r, sel.focus.r), r2: Math.max(sel.anchor.r, sel.focus.r), c1: Math.min(sel.anchor.c, sel.focus.c), c2: Math.max(sel.anchor.c, sel.focus.c) })
const rangeLabel = (sel: Selection) => { const { r1, r2, c1, c2 } = rangeOf(sel); return r1 === r2 && c1 === c2 ? addr(r1, c1) : `${addr(r1, c1)}:${addr(r2, c2)}` }

/** Removes empty style fields so cells stay small. */
function tidy(style: CellStyle | undefined) {
  if (!style) return undefined
  const out: CellStyle = {}
  for (const [key, value] of Object.entries(style)) if (value !== undefined && value !== false && value !== '' && !(key === 'fmt' && value === 'auto')) (out as Record<string, unknown>)[key] = value
  return Object.keys(out).length ? out : undefined
}

function setCell(cells: Record<string, Cell>, key: string, value: string, style?: CellStyle) {
  const s = tidy(style)
  if (value === '' && !s) delete cells[key]
  else cells[key] = s ? { v: value, s } : { v: value }
}

/** Where a formula is waiting for a reference (after "=", an operator, "(" or ","). */
const wantsReference = (draft: string, caret: number) => draft.startsWith('=') && /[=+\-*/^&(,:<>]\s*$/.test(draft.slice(0, caret))

function FnSuggestions({ draft, onPick }: { draft: string; onPick: (name: string) => void }) {
  const match = /(?:^=|[=+\-*/^&(,<>]\s*)([A-Za-z]{1,})$/.exec(draft)
  if (!draft.startsWith('=') || !match) return null
  const prefix = match[1].toUpperCase()
  const names = FUNCTION_NAMES.filter(name => name.startsWith(prefix) && name !== prefix).slice(0, 6)
  if (!names.length) return null
  return (
    <div className="absolute left-0 top-full z-50 mt-1 w-52 overflow-hidden rounded-lg border border-black/10 bg-white py-1 text-[12px] text-[#202124] shadow-xl">
      {names.map((name, index) => <button key={name} type="button" onMouseDown={event => { event.preventDefault(); onPick(name) }} className={`flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-[#e8f0fe] ${index === 0 ? 'bg-[#f1f3f4]' : ''}`}><span className="font-mono font-semibold">{name}</span>{index === 0 ? <span className="text-[10px] text-[#80868b]">Tab</span> : null}</button>)}
    </div>
  )
}

type RowProps = { sheet: Sheet; row: number; cols: number; lefts: number[]; widths: number[]; evaluator: Evaluator; version: number; selectedRow: boolean; style?: CSSProperties }

const GridRow = memo(function GridRow({ sheet, row, cols, widths, evaluator, selectedRow, style }: RowProps) {
  const cells: ReactNode[] = []
  for (let c = 0; c < cols; c++) {
    const key = addr(row, c)
    const cell = sheet.cells[key]
    const s = cell?.s
    let text = ''
    let align: CellStyle['align'] = s?.align
    let error = false
    if (cell && cell.v !== '') {
      const value = evaluator.value(sheet, key)
      text = formatValue(value, s, evaluator.hint(sheet, key))
      error = isErrorValue(value)
      if (!align) align = typeof value === 'number' ? 'right' : typeof value === 'boolean' || error ? 'center' : 'left'
    }
    cells.push(
      <div
        key={c}
        className={`relative shrink-0 border-b border-r border-[#e2e3e3] px-[5px] leading-[23px] ${s?.wrap ? 'whitespace-normal break-words leading-[15px] py-[3px]' : 'truncate whitespace-pre'}`}
        style={{
          width: widths[c],
          height: ROW_HEIGHT,
          textAlign: align,
          fontWeight: s?.b ? 700 : undefined,
          fontStyle: s?.i ? 'italic' : undefined,
          textDecoration: [s?.u ? 'underline' : '', s?.s ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
          color: error ? '#d93025' : s?.color,
          background: s?.fill,
          fontSize: s?.size ? `${s.size}px` : undefined,
        }}
        title={error ? `${text}: check this formula` : undefined}
      >{text}</div>,
    )
  }
  return (
    <div className="flex" style={style}>
      <div className={`sticky left-0 z-10 flex shrink-0 items-center justify-center border-b border-r border-[#c4c7c5] text-[11px] ${selectedRow ? 'bg-[#d3e3fd] font-semibold text-[#0b57d0]' : 'bg-[#f8f9fa] text-[#5f6368]'}`} style={{ width: HEADER_W, height: ROW_HEIGHT }}>{row + 1}</div>
      {cells}
    </div>
  )
})

export default function SheetsEditor() {
  const { sheetId } = useParams<{ sheetId: string }>()
  const item = useMemo(() => (sheetId ? getItem(sheetId) : null), [sheetId])
  const navigate = useNavigate()
  const [workbook, setWorkbook] = useState<Workbook | null>(null)
  useEffect(() => {
    if (!item || item.kind !== 'sheet') { navigate('/drive', { replace: true }); return }
    let active = true
    void readSheetData<Workbook>(item.id).then(data => { if (active) setWorkbook(data?.sheets?.length ? data : makeWorkbook()) })
    return () => { active = false }
  }, [item, navigate])
  if (!item || item.kind !== 'sheet') return null
  if (!workbook) return <main className="mac-ui flex h-[100dvh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></main>
  return <SheetsWorkspace key={item.id} item={item} initial={workbook} />
}

function SheetsWorkspace({ item, initial }: { item: DriveItem; initial: Workbook }) {
  const navigate = useNavigate()
  const download = useDownload()
  const [book, setBook] = useState(initial)
  const [active, setActive] = useState(0)
  const [sel, setSel] = useState<Selection>({ anchor: { r: 0, c: 0 }, focus: { r: 0, c: 0 } })
  const [editing, setEditing] = useState<Editing | null>(null)
  const [name, setName] = useState(item.name)
  const [starred, setStarred] = useState(item.starred)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; entries: MenuEntry[] } | null>(null)
  const [dialog, setDialog] = useState<ReactNode>(null)
  const [scroll, setScroll] = useState({ top: 0, left: 0, height: 600, width: 1000 })
  const [fill, setFill] = useState<Selection | null>(null)
  const [, force] = useState(0)
  const history = useRef({ past: [] as Workbook[], future: [] as Workbook[] })
  const bookRef = useRef(book)
  bookRef.current = book
  const scroller = useRef<HTMLDivElement | null>(null)
  const grid = useRef<HTMLDivElement | null>(null)
  const cellInput = useRef<HTMLTextAreaElement | null>(null)
  const barInput = useRef<HTMLInputElement | null>(null)
  /** A hidden text box that takes typing (keyboards, phones, IME) while the grid is selected. */
  const sink = useRef<HTMLTextAreaElement | null>(null)
  const dragging = useRef<'select' | 'fill' | 'ref' | null>(null)
  const refStart = useRef<{ draft: string; caret: number; at: Pos } | null>(null)
  const clipboard = useRef<{ text: string; cells: Array<Array<Cell | null>>; origin: Pos; cut: boolean; sheetId: string; range: ReturnType<typeof rangeOf> } | null>(null)
  const saveTimer = useRef(0)

  const sheet = book.sheets[Math.min(active, book.sheets.length - 1)]
  const evaluator = useMemo(() => new Evaluator(book), [book])
  const version = useMemo(() => Math.random(), [book])

  const widths = useMemo(() => Array.from({ length: sheet.cols }, (_, c) => sheet.colWidths[c] ?? DEFAULT_COL_WIDTH), [sheet.cols, sheet.colWidths])
  const lefts = useMemo(() => { const out = [0]; for (const w of widths) out.push(out[out.length - 1] + w); return out }, [widths])
  const totalWidth = lefts[lefts.length - 1]
  const frozen = Math.min(sheet.frozenRows ?? 0, sheet.rows)

  useEffect(() => { markOpened(item.id); focusGrid() }, [item.id])
  useEffect(() => { document.title = `${name} · Spyda Sheets`; return () => { document.title = 'Spyda' } }, [name])

  /* ── saving and history ──────────────────────────────────────────── */

  const persist = useCallback(async (next: Workbook) => {
    await writeSheetData(item.id, next)
    updateItem(item.id, { size: JSON.stringify(next).length, grid: gridPreview(next) })
    setSaveState('saved')
  }, [item.id])

  useEffect(() => {
    if (book === initial) return
    setSaveState('saving')
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => { saveTimer.current = 0; void persist(book) }, 600)
  }, [book, initial, persist])

  useEffect(() => {
    const flush = () => { if (saveTimer.current) { window.clearTimeout(saveTimer.current); void persist(bookRef.current) } }
    window.addEventListener('beforeunload', flush)
    return () => { window.removeEventListener('beforeunload', flush); flush() }
  }, [persist])

  const commit = useCallback((next: Workbook) => {
    history.current.past.push(bookRef.current)
    if (history.current.past.length > MAX_UNDO) history.current.past.shift()
    history.current.future = []
    setBook(next)
  }, [])

  /** Changes the active sheet's cells (and optionally its other fields). */
  const editSheet = useCallback((fn: (cells: Record<string, Cell>, sheet: Sheet) => Partial<Sheet> | void) => {
    const current = bookRef.current
    const index = Math.min(active, current.sheets.length - 1)
    const target = current.sheets[index]
    const cells = { ...target.cells }
    const extra = fn(cells, target) ?? {}
    const next = { sheets: current.sheets.map((other, i) => (i === index ? { ...other, cells, ...extra } : other)) }
    commit(next)
  }, [active, commit])

  const undo = () => { const prev = history.current.past.pop(); if (!prev) return; history.current.future.push(bookRef.current); setBook(prev); force(n => n + 1) }
  const redo = () => { const next = history.current.future.pop(); if (!next) return; history.current.past.push(bookRef.current); setBook(next); force(n => n + 1) }

  /** Spyda AI: the workbook out as its filled cells, checked operations back in, one undo step. */
  const [assistOpen, setAssistOpen] = useState(false)
  const selRef = useRef(sel)
  selRef.current = sel
  const activeRef = useRef(active)
  activeRef.current = active
  const assist = useToolAssist(async (instruction, attached) => {
    const index = Math.min(activeRef.current, bookRef.current.sheets.length - 1)
    const box = rangeOf(selRef.current)
    const label = box.r1 === box.r2 && box.c1 === box.c2 ? addr(box.r1, box.c1) : `${addr(box.r1, box.c1)}:${addr(box.r2, box.c2)}`
    const result = await requestToolAssist(
      'sheet',
      { instruction, document: { title: name, ...describeWorkbook(bookRef.current, index, label) }, attached },
      await spydaRequestHeaders({ openai: '', groq: '' }, pickedModel('tools')),
    )
    // Apply to the workbook as it is now, so edits made while Spyda worked are kept.
    const now = Math.min(activeRef.current, bookRef.current.sheets.length - 1)
    const applied = applySheetOperations(bookRef.current, now, result.operations)
    if (applied.applied) {
      commit(applied.book)
      if (applied.firstAdded >= 0) setActive(applied.firstAdded)
    }
    return { text: `${result.reply}${skippedNote(applied.applied, applied.skipped, result.operations.length > 0)}`, by: result.by }
  }, 'Spyda AI could not change the spreadsheet.')

  /* ── geometry ────────────────────────────────────────────────────── */

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const update = () => setScroll({ top: el.scrollTop, left: el.scrollLeft, height: el.clientHeight, width: el.clientWidth })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll', update, { passive: true })
    return () => { observer.disconnect(); el.removeEventListener('scroll', update) }
  }, [])

  const firstRow = Math.max(frozen, Math.floor(scroll.top / ROW_HEIGHT) - 6)
  const lastRow = Math.min(sheet.rows - 1, Math.ceil((scroll.top + scroll.height) / ROW_HEIGHT) + 6)

  const cellAt = useCallback((clientX: number, clientY: number): Pos => {
    const el = scroller.current!
    const box = el.getBoundingClientRect()
    const x = clientX - box.left + el.scrollLeft - HEADER_W
    const yView = clientY - box.top - HEADER_H
    const frozenH = frozen * ROW_HEIGHT
    const y = yView < frozenH ? yView : yView + el.scrollTop
    let c = 0
    while (c < widths.length - 1 && lefts[c + 1] <= x) c++
    const r = Math.max(0, Math.min(sheet.rows - 1, Math.floor(y / ROW_HEIGHT)))
    return { r, c: Math.max(0, c) }
  }, [frozen, lefts, sheet.rows, widths.length])

  /** Brings a cell into view. */
  const reveal = useCallback((pos: Pos) => {
    const el = scroller.current
    if (!el) return
    const left = lefts[pos.c], right = lefts[pos.c + 1]
    const viewW = el.clientWidth - HEADER_W
    if (left < el.scrollLeft) el.scrollLeft = left
    else if (right > el.scrollLeft + viewW) el.scrollLeft = right - viewW
    if (pos.r < frozen) return
    const top = pos.r * ROW_HEIGHT, bottom = top + ROW_HEIGHT
    const viewTop = el.scrollTop + frozen * ROW_HEIGHT
    const viewH = el.clientHeight - HEADER_H - frozen * ROW_HEIGHT
    if (top < viewTop) el.scrollTop = top - frozen * ROW_HEIGHT
    else if (bottom > el.scrollTop + frozen * ROW_HEIGHT + viewH) el.scrollTop = bottom - viewH - frozen * ROW_HEIGHT
  }, [frozen, lefts])

  const select = useCallback((pos: Pos, extend = false) => {
    const clamped = { r: Math.max(0, Math.min(sheet.rows - 1, pos.r)), c: Math.max(0, Math.min(sheet.cols - 1, pos.c)) }
    setSel(current => (extend ? { anchor: current.anchor, focus: clamped } : { anchor: clamped, focus: clamped }))
    reveal(clamped)
  }, [reveal, sheet.cols, sheet.rows])

  const SINK_TEXT = '​'
  function focusGrid() {
    const el = sink.current
    if (!el) return
    el.value = SINK_TEXT
    el.focus({ preventScroll: true })
    el.select()
  }

  /* ── editing cells ───────────────────────────────────────────────── */

  const raw = (pos: Pos) => sheet.cells[addr(pos.r, pos.c)]?.v ?? ''

  const startEdit = (pos: Pos, draft?: string, origin: 'cell' | 'bar' = 'cell') => {
    const value = draft ?? raw(pos)
    setEditing({ r: pos.r, c: pos.c, draft: value, caret: value.length, origin })
  }

  const commitEdit = useCallback((move?: Pos) => {
    if (!editing) return
    const key = addr(editing.r, editing.c)
    let value = editing.draft
    // Close brackets the user left open.
    if (value.startsWith('=')) { const open = (value.match(/\(/g) ?? []).length - (value.match(/\)/g) ?? []).length; if (open > 0) value += ')'.repeat(open) }
    if (value !== (sheet.cells[key]?.v ?? '')) {
      const typed = parseLiteral(value).hint
      editSheet(cells => {
        const style = cells[key]?.s
        // Typing "15%" or "$4" sets the cell's format, as Excel does.
        const nextStyle = typed && !style?.fmt && (typed === 'percent' || typed === 'currency' || typed === 'date') ? { ...style, fmt: typed, ...(typed === 'currency' ? { cur: /[$€£₦¥]/.exec(value)?.[0] ?? '$' } : {}), ...(typed === 'percent' ? { dp: Math.max(0, (value.split('.')[1]?.replace('%', '').length ?? 0)) } : {}) } : style
        setCell(cells, key, value, nextStyle)
        const p = parseAddr(key)!
        if (p.row >= sheet.rows - 1) return { rows: sheet.rows + 50 }
      })
    }
    setEditing(null)
    if (move) select(move)
    window.setTimeout(focusGrid, 0)
  }, [editSheet, editing, select, sheet.cells, sheet.rows])

  const cancelEdit = () => { setEditing(null); focusGrid() }

  useEffect(() => {
    if (!editing || editing.origin !== 'cell') return
    const el = cellInput.current
    if (!el || document.activeElement === el) return
    el.focus()
    const caret = editing.caret ?? el.value.length
    el.setSelectionRange(caret, caret)
  }, [editing])

  const insertReference = (ref: string) => {
    setEditing(current => {
      if (!current) return current
      const start = refStart.current
      const base = start ? start.draft : current.draft
      const caret = start ? start.caret : current.caret ?? current.draft.length
      const draft = base.slice(0, caret) + ref + base.slice(caret)
      return { ...current, draft, caret: caret + ref.length }
    })
  }

  const acceptSuggestion = (fn: string) => {
    setEditing(current => current ? { ...current, draft: current.draft.replace(/([A-Za-z]+)$/, `${fn}(`), caret: undefined } : current)
    window.setTimeout(() => { const el = editing?.origin === 'bar' ? barInput.current : cellInput.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) } }, 0)
  }

  /* ── styles ──────────────────────────────────────────────────────── */

  const { r1, r2, c1, c2 } = rangeOf(sel)
  const activeKey = addr(sel.focus.r, sel.focus.c)
  const anchorKey = addr(sel.anchor.r, sel.anchor.c)
  const activeStyle = sheet.cells[anchorKey]?.s ?? {}

  const styleRange = (patch: (style: CellStyle) => CellStyle) => {
    editSheet(cells => {
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
        const key = addr(r, c)
        setCell(cells, key, cells[key]?.v ?? '', patch({ ...(cells[key]?.s ?? {}) }))
      }
    })
  }
  const toggle = (field: 'b' | 'i' | 'u' | 's' | 'wrap') => { const on = !activeStyle[field]; styleRange(style => ({ ...style, [field]: on })) }
  const setFormat = (fmt: NumFmt, extra: Partial<CellStyle> = {}) => styleRange(style => ({ ...style, fmt, ...extra }))
  const stepDecimals = (direction: 1 | -1) => styleRange(style => {
    const value = evaluator.value(sheet, anchorKey)
    const fmt = style.fmt && style.fmt !== 'auto' && style.fmt !== 'text' && style.fmt !== 'date' ? style.fmt : 'number'
    const current = style.dp ?? (fmt === 'percent' ? 0 : typeof value === 'number' && !style.fmt ? (String(value).split('.')[1]?.length ?? 0) : 2)
    return { ...style, fmt, dp: Math.max(0, Math.min(10, current + direction)) }
  })

  /* ── clearing, copying, pasting, filling ─────────────────────────── */

  const clearRange = (keepStyle = true) => editSheet(cells => {
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) { const key = addr(r, c); if (keepStyle) setCell(cells, key, '', cells[key]?.s); else delete cells[key] }
  })

  const copy = (cut: boolean) => {
    const rows: string[] = []
    const cells: Array<Array<Cell | null>> = []
    for (let r = r1; r <= r2; r++) {
      const line: string[] = []
      const cellRow: Array<Cell | null> = []
      for (let c = c1; c <= c2; c++) {
        const key = addr(r, c)
        const cell = sheet.cells[key]
        line.push(cell ? formatValue(evaluator.value(sheet, key), cell.s, evaluator.hint(sheet, key)).replace(/\t|\n/g, ' ') : '')
        cellRow.push(cell ? { ...cell } : null)
      }
      rows.push(line.join('\t'))
      cells.push(cellRow)
    }
    const text = rows.join('\n')
    clipboard.current = { text, cells, origin: { r: r1, c: c1 }, cut, sheetId: sheet.id, range: { r1, r2, c1, c2 } }
    return text
  }

  const paste = (text: string) => {
    const internal = clipboard.current && clipboard.current.text === text ? clipboard.current : null
    const block: Array<Array<Cell | null>> = internal ? internal.cells : parseCSV(text.replace(/\r?\n$/, ''), text.includes('\t') ? '\t' : ',').map(row => row.map(value => (value === '' ? null : { v: value })))
    if (!block.length) return
    const height = block.length, width = Math.max(...block.map(row => row.length))
    // A single copied cell fills the whole selection.
    const repeatR = height === 1 && width === 1 ? r2 - r1 + 1 : height
    const repeatC = height === 1 && width === 1 ? c2 - c1 + 1 : width
    editSheet((cells, target) => {
      if (internal?.cut && internal.sheetId === target.id) for (let r = internal.range.r1; r <= internal.range.r2; r++) for (let c = internal.range.c1; c <= internal.range.c2; c++) delete cells[addr(r, c)]
      for (let dr = 0; dr < repeatR; dr++) for (let dc = 0; dc < repeatC; dc++) {
        const source = block[dr % height]?.[dc % width] ?? null
        const r = r1 + dr, c = c1 + dc
        const key = addr(r, c)
        if (!source) { if (internal) delete cells[key]; else setCell(cells, key, '', cells[key]?.s); continue }
        let value = source.v
        if (internal && !internal.cut && value.startsWith('=')) value = shiftFormula(value, r - (internal.origin.r + (dr % height)), c - (internal.origin.c + (dc % width)))
        setCell(cells, key, value, internal ? source.s : cells[key]?.s)
      }
      return { rows: Math.max(target.rows, r1 + repeatR + 20), cols: Math.max(target.cols, c1 + repeatC) }
    })
    if (internal?.cut) clipboard.current = null
    setSel({ anchor: { r: r1, c: c1 }, focus: { r: r1 + repeatR - 1, c: c1 + repeatC - 1 } })
  }

  const fillTo = (target: Selection) => {
    const src = rangeOf(sel)
    const dst = rangeOf(target)
    const srcH = src.r2 - src.r1 + 1, srcW = src.c2 - src.c1 + 1
    editSheet(cells => {
      const down = dst.r2 > src.r2 || dst.r1 < src.r1
      for (let r = dst.r1; r <= dst.r2; r++) for (let c = dst.c1; c <= dst.c2; c++) {
        if (r >= src.r1 && r <= src.r2 && c >= src.c1 && c <= src.c2) continue
        const sr = src.r1 + (((r - src.r1) % srcH) + srcH) % srcH
        const sc = src.c1 + (((c - src.c1) % srcW) + srcW) % srcW
        const source = cells[addr(sr, sc)]
        const key = addr(r, c)
        if (!source) { delete cells[key]; continue }
        let value = source.v
        if (value.startsWith('=')) value = shiftFormula(value, r - sr, c - sc)
        else {
          // Two or more numbers in a line continue as a series (1, 2 → 3, 4).
          const line = down ? Array.from({ length: srcH }, (_, i) => parseLiteral(cells[addr(src.r1 + i, sc)]?.v ?? '').value) : Array.from({ length: srcW }, (_, i) => parseLiteral(cells[addr(sr, src.c1 + i)]?.v ?? '').value)
          if (line.length >= 2 && line.every(v => typeof v === 'number')) {
            const nums = line as number[]
            const step = nums[1] - nums[0]
            if (nums.every((n, i) => i === 0 || Math.abs(n - nums[i - 1] - step) < 1e-9)) {
              const offset = down ? r - src.r1 : c - src.c1
              value = String(Number((nums[0] + step * offset).toPrecision(12)))
            }
          }
        }
        setCell(cells, key, value, source.s)
      }
    })
    setSel(target)
  }

  const fillDown = () => {
    if (r2 === r1) return
    editSheet(cells => {
      for (let c = c1; c <= c2; c++) {
        const source = cells[addr(r1, c)]
        for (let r = r1 + 1; r <= r2; r++) { const key = addr(r, c); if (!source) delete cells[key]; else setCell(cells, key, source.v.startsWith('=') ? shiftFormula(source.v, r - r1, 0) : source.v, source.s) }
      }
    })
  }

  /* ── structure ───────────────────────────────────────────────────── */

  const structure = (axis: 'row' | 'col', index: number, count: number) => {
    commit(changeStructure(bookRef.current, sheet.id, axis, index, count))
  }

  const sortBy = (col: number, descending: boolean) => {
    const hasRange = r2 > r1
    const top = hasRange ? r1 : (frozen || 0)
    const bottom = hasRange ? r2 : usedRows(sheet) - 1
    const left = hasRange ? c1 : 0
    const right = hasRange ? c2 : Math.max(usedCols(sheet) - 1, col)
    if (bottom <= top) return
    const rows = Array.from({ length: bottom - top + 1 }, (_, i) => top + i)
    const keyOf = (r: number) => evaluator.value(sheet, addr(r, col))
    rows.sort((a, b) => {
      const x = keyOf(a), y = keyOf(b)
      if (x === null || x === '') return 1
      if (y === null || y === '') return -1
      const diff = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' })
      return descending ? -diff : diff
    })
    editSheet(cells => {
      const snapshot = rows.map(r => Array.from({ length: right - left + 1 }, (_, i) => sheet.cells[addr(r, left + i)] ?? null))
      snapshot.forEach((line, i) => line.forEach((cell, j) => { const key = addr(top + i, left + j); if (cell) cells[key] = { ...cell, v: cell.v.startsWith('=') ? shiftFormula(cell.v, top + i - rows[i], 0) : cell.v }; else delete cells[key] }))
    })
  }

  const insertFunction = (fn: string) => {
    if (r2 > r1 || c2 > c1) {
      // A range picked: put the total under it (or to its right for a single row).
      const below = r2 > r1
      const target = below ? { r: r2 + 1, c: c1 } : { r: r1, c: c2 + 1 }
      editSheet(cells => {
        if (below) for (let c = c1; c <= c2; c++) setCell(cells, addr(r2 + 1, c), `=${fn}(${addr(r1, c)}:${addr(r2, c)})`, cells[addr(r2 + 1, c)]?.s)
        else setCell(cells, addr(target.r, target.c), `=${fn}(${addr(r1, c1)}:${addr(r1, c2)})`, cells[addr(target.r, target.c)]?.s)
      })
      select(target)
      return
    }
    // One cell: start the formula over the numbers above it.
    let top = sel.focus.r - 1
    while (top >= 0 && typeof evaluator.value(sheet, addr(top, sel.focus.c)) === 'number') top--
    const range = top + 1 <= sel.focus.r - 1 ? `${addr(top + 1, sel.focus.c)}:${addr(sel.focus.r - 1, sel.focus.c)}` : ''
    startEdit(sel.focus, `=${fn}(${range}`)
  }

  /* ── keyboard ────────────────────────────────────────────────────── */

  const edgeJump = (from: Pos, dr: number, dc: number): Pos => {
    const filled = (p: Pos) => (sheet.cells[addr(p.r, p.c)]?.v ?? '') !== ''
    let p = { ...from }
    const inside = (q: Pos) => q.r >= 0 && q.c >= 0 && q.r < sheet.rows && q.c < sheet.cols
    const next = (q: Pos) => ({ r: q.r + dr, c: q.c + dc })
    if (filled(p) && inside(next(p)) && filled(next(p))) { while (inside(next(p)) && filled(next(p))) p = next(p); return p }
    p = next(p)
    while (inside(p) && !filled(p)) { if (!inside(next(p))) return p; p = next(p) }
    return inside(p) ? p : from
  }

  const onGridKey = (event: ReactKeyboardEvent) => {
    if (editing) return
    const mod = event.ctrlKey || event.metaKey
    const key = event.key
    const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
    if (moves[key]) {
      event.preventDefault()
      const [dr, dc] = moves[key]
      const from = sel.focus
      const to = mod ? edgeJump(from, dr, dc) : { r: from.r + dr, c: from.c + dc }
      select(to, event.shiftKey)
      return
    }
    if (key === 'Tab') { event.preventDefault(); select({ r: sel.focus.r, c: sel.focus.c + (event.shiftKey ? -1 : 1) }); return }
    if (key === 'Enter') { event.preventDefault(); if (event.shiftKey) select({ r: sel.focus.r - 1, c: sel.focus.c }); else startEdit(sel.anchor); return }
    if (key === 'F2') { event.preventDefault(); startEdit(sel.anchor); return }
    if (key === 'Delete' || key === 'Backspace') { event.preventDefault(); clearRange(); return }
    if (key === 'Home') { event.preventDefault(); select({ r: mod ? 0 : sel.focus.r, c: 0 }, event.shiftKey); return }
    if (key === 'End') { event.preventDefault(); select({ r: mod ? Math.max(0, usedRows(sheet) - 1) : sel.focus.r, c: Math.max(0, usedCols(sheet) - 1) }, event.shiftKey); return }
    if (key === 'PageDown' || key === 'PageUp') { event.preventDefault(); const page = Math.max(1, Math.floor(scroll.height / ROW_HEIGHT) - 2); select({ r: sel.focus.r + (key === 'PageDown' ? page : -page), c: sel.focus.c }, event.shiftKey); return }
    if (mod) {
      const k = key.toLowerCase()
      if (k === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return }
      if (k === 'y') { event.preventDefault(); redo(); return }
      if (k === 'b') { event.preventDefault(); toggle('b'); return }
      if (k === 'i') { event.preventDefault(); toggle('i'); return }
      if (k === 'u') { event.preventDefault(); toggle('u'); return }
      if (k === 'a') { event.preventDefault(); setSel({ anchor: { r: 0, c: 0 }, focus: { r: sheet.rows - 1, c: sheet.cols - 1 } }); return }
      if (k === 'd') { event.preventDefault(); fillDown(); return }
      if (k === 's') { event.preventDefault(); void persist(bookRef.current); return }
      return
    }
    // Printable keys reach the hidden text box and start editing from its input event.
  }

  const onSinkInput = (event: { currentTarget: HTMLTextAreaElement }) => {
    const typed = event.currentTarget.value.replace(/​/g, '')
    event.currentTarget.value = SINK_TEXT
    event.currentTarget.select()
    if (typed && !editing) startEdit(sel.anchor, typed)
  }

  const onEditorKey = (event: ReactKeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (!editing) return
    const el = event.currentTarget
    if (event.key === 'Tab' && editing.draft.startsWith('=')) {
      const match = /([A-Za-z]+)$/.exec(editing.draft)
      const candidates = match ? FUNCTION_NAMES.filter(name => name.startsWith(match[1].toUpperCase()) && name !== match[1].toUpperCase()) : []
      if (candidates.length) { event.preventDefault(); acceptSuggestion(candidates[0]); return }
    }
    if (event.key === 'Enter' && event.altKey) { event.preventDefault(); const caret = el.selectionStart ?? editing.draft.length; setEditing({ ...editing, draft: `${editing.draft.slice(0, caret)}\n${editing.draft.slice(caret)}`, caret: caret + 1 }); return }
    if (event.key === 'Enter') { event.preventDefault(); commitEdit({ r: editing.r + (event.shiftKey ? -1 : 1), c: editing.c }); return }
    if (event.key === 'Tab') { event.preventDefault(); commitEdit({ r: editing.r, c: editing.c + (event.shiftKey ? -1 : 1) }); return }
    if (event.key === 'Escape') { event.preventDefault(); cancelEdit(); return }
    // Arrow keys leave a cell typed from scratch, as in Excel; formulas keep the caret.
    if (editing.origin === 'cell' && !editing.draft.startsWith('=') && event.key.startsWith('Arrow') && editing.caret === undefined) {
      const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
      event.preventDefault()
      const [dr, dc] = moves[event.key]
      commitEdit({ r: editing.r + dr, c: editing.c + dc })
    }
  }

  /* ── pointer ─────────────────────────────────────────────────────── */

  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest('[data-editor]')) return
    if (target.closest('[data-fill]')) { event.preventDefault(); dragging.current = 'fill'; setFill(sel); (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); return }
    const frame = scroller.current!.getBoundingClientRect()
    if (event.clientX - frame.left < HEADER_W && event.clientY - frame.top > HEADER_H) {
      const row = cellAt(frame.left + HEADER_W + 1, event.clientY).r
      headerDown(event, 'row', row)
      return
    }
    const pos = cellAt(event.clientX, event.clientY)
    if (editing && wantsReference(editing.draft, editing.caret ?? editing.draft.length)) {
      event.preventDefault()
      refStart.current = { draft: editing.draft, caret: editing.caret ?? editing.draft.length, at: pos }
      dragging.current = 'ref'
      insertReference(addr(pos.r, pos.c))
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      return
    }
    if (editing) commitEdit()
    if (event.pointerType === 'touch') {
      // On phones a tap selects; a tap on the selected cell edits.
      if (sel.anchor.r === pos.r && sel.anchor.c === pos.c && r1 === r2 && c1 === c2) startEdit(pos)
      else select(pos, event.shiftKey)
      return
    }
    event.preventDefault()
    select(pos, event.shiftKey)
    dragging.current = 'select'
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    focusGrid()
  }

  const onPointerMove = (event: ReactPointerEvent) => {
    if (!dragging.current) return
    const pos = cellAt(event.clientX, event.clientY)
    if (dragging.current === 'select') setSel(current => (current.focus.r === pos.r && current.focus.c === pos.c ? current : { anchor: current.anchor, focus: pos }))
    if (dragging.current === 'ref' && refStart.current) {
      const start = refStart.current.at
      const ref = start.r === pos.r && start.c === pos.c ? addr(pos.r, pos.c) : `${addr(Math.min(start.r, pos.r), Math.min(start.c, pos.c))}:${addr(Math.max(start.r, pos.r), Math.max(start.c, pos.c))}`
      insertReference(ref)
    }
    if (dragging.current === 'fill') {
      const src = rangeOf(sel)
      const downBy = pos.r > src.r2 ? pos.r - src.r2 : pos.r < src.r1 ? pos.r - src.r1 : 0
      const rightBy = pos.c > src.c2 ? pos.c - src.c2 : pos.c < src.c1 ? pos.c - src.c1 : 0
      // Fill along whichever way the pointer went further.
      const vertical = Math.abs(downBy) >= Math.abs(rightBy)
      const next = vertical
        ? { anchor: { r: Math.min(src.r1, pos.r), c: src.c1 }, focus: { r: Math.max(src.r2, pos.r), c: src.c2 } }
        : { anchor: { r: src.r1, c: Math.min(src.c1, pos.c) }, focus: { r: src.r2, c: Math.max(src.c2, pos.c) } }
      setFill(next)
    }
  }

  const onPointerUp = () => {
    if (dragging.current === 'fill' && fill) { const a = rangeOf(fill), b = rangeOf(sel); if (a.r1 !== b.r1 || a.r2 !== b.r2 || a.c1 !== b.c1 || a.c2 !== b.c2) fillTo(fill) }
    if (dragging.current === 'ref') {
      refStart.current = null
      window.setTimeout(() => { const el = editing?.origin === 'bar' ? barInput.current : cellInput.current; el?.focus() }, 0)
    }
    dragging.current = null
    setFill(null)
  }

  const onCellMenu = (event: ReactMouseEvent) => {
    event.preventDefault()
    const pos = cellAt(event.clientX, event.clientY)
    if (pos.r < r1 || pos.r > r2 || pos.c < c1 || pos.c > c2) select(pos)
    const rows = r2 - r1 + 1, cols = c2 - c1 + 1
    setMenu({
      at: { x: event.clientX, y: event.clientY },
      entries: [
        { label: 'Cut', hint: 'Ctrl+X', onClick: () => { const text = copy(true); void navigator.clipboard?.writeText(text) } },
        { label: 'Copy', hint: 'Ctrl+C', icon: <Copy />, onClick: () => { const text = copy(false); void navigator.clipboard?.writeText(text) } },
        { label: 'Paste', hint: 'Ctrl+V', onClick: () => { void navigator.clipboard?.readText().then(paste).catch(() => { if (clipboard.current) paste(clipboard.current.text) }) } },
        'divider',
        { label: `Insert ${rows > 1 ? `${rows} rows` : 'row'} above`, onClick: () => structure('row', r1, rows) },
        { label: `Insert ${rows > 1 ? `${rows} rows` : 'row'} below`, onClick: () => structure('row', r2 + 1, rows) },
        { label: `Insert ${cols > 1 ? `${cols} columns` : 'column'} left`, onClick: () => structure('col', c1, cols) },
        { label: `Insert ${cols > 1 ? `${cols} columns` : 'column'} right`, onClick: () => structure('col', c2 + 1, cols) },
        'divider',
        { label: rows > 1 ? `Delete rows ${r1 + 1}–${r2 + 1}` : `Delete row ${r1 + 1}`, onClick: () => structure('row', r1, -rows) },
        { label: cols > 1 ? `Delete columns ${colName(c1)}–${colName(c2)}` : `Delete column ${colName(c1)}`, onClick: () => structure('col', c1, -cols) },
        { label: 'Clear contents', hint: 'Del', onClick: () => clearRange() },
        'divider',
        { label: `Sort A → Z by column ${colName(sel.focus.c)}`, onClick: () => sortBy(sel.focus.c, false) },
        { label: `Sort Z → A by column ${colName(sel.focus.c)}`, onClick: () => sortBy(sel.focus.c, true) },
      ],
    })
  }

  // Clipboard events reach the grid when it has focus.
  useEffect(() => {
    const el = sink.current
    if (!el) return
    const onCopy = (event: ClipboardEvent) => { if (editing) return; event.preventDefault(); event.clipboardData?.setData('text/plain', copy(false)) }
    const onCut = (event: ClipboardEvent) => { if (editing) return; event.preventDefault(); event.clipboardData?.setData('text/plain', copy(true)) }
    const onPaste = (event: ClipboardEvent) => { if (editing) return; event.preventDefault(); paste(event.clipboardData?.getData('text/plain') ?? '') }
    el.addEventListener('copy', onCopy)
    el.addEventListener('cut', onCut)
    el.addEventListener('paste', onPaste)
    return () => { el.removeEventListener('copy', onCopy); el.removeEventListener('cut', onCut); el.removeEventListener('paste', onPaste) }
  })

  /* ── column resizing and header selection ────────────────────────── */

  const startResize = (event: ReactPointerEvent, col: number) => {
    event.preventDefault()
    event.stopPropagation()
    const startX = event.clientX
    const start = widths[col]
    let latest = start
    const move = (e: PointerEvent) => { latest = Math.max(30, Math.min(800, start + e.clientX - startX)); setBook(current => ({ sheets: current.sheets.map(s => (s.id === sheet.id ? { ...s, colWidths: { ...s.colWidths, [col]: latest } } : s)) })) }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (latest !== start) { history.current.past.push({ sheets: bookRef.current.sheets.map(s => (s.id === sheet.id ? { ...s, colWidths: { ...s.colWidths, [col]: start } } : s)) }); history.current.future = [] }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const autoFit = (col: number) => {
    let width = 40
    const canvas = document.createElement('canvas').getContext('2d')!
    canvas.font = '13px Arial'
    for (let r = 0; r < usedRows(sheet); r++) {
      const key = addr(r, col)
      const cell = sheet.cells[key]
      if (!cell) continue
      width = Math.max(width, canvas.measureText(formatValue(evaluator.value(sheet, key), cell.s, evaluator.hint(sheet, key))).width + 16)
    }
    editSheet((_cells, target) => ({ colWidths: { ...target.colWidths, [col]: Math.min(600, Math.ceil(width)) } }))
  }

  const headerDown = (event: ReactPointerEvent, kind: 'col' | 'row', index: number) => {
    if (editing) commitEdit()
    event.preventDefault()
    focusGrid()
    if (kind === 'col') setSel(current => (event.shiftKey ? { anchor: { r: 0, c: current.anchor.c }, focus: { r: sheet.rows - 1, c: index } } : { anchor: { r: 0, c: index }, focus: { r: sheet.rows - 1, c: index } }))
    else setSel(current => (event.shiftKey ? { anchor: { r: current.anchor.r, c: 0 }, focus: { r: index, c: sheet.cols - 1 } } : { anchor: { r: index, c: 0 }, focus: { r: index, c: sheet.cols - 1 } }))
  }

  /* ── sheets (tabs) ───────────────────────────────────────────────── */

  const addSheet = () => {
    const names = new Set(book.sheets.map(s => s.name.toLowerCase()))
    let n = book.sheets.length + 1
    while (names.has(`sheet${n}`)) n++
    commit({ sheets: [...book.sheets, makeSheet(`Sheet${n}`)] })
    setActive(book.sheets.length)
    setSel({ anchor: { r: 0, c: 0 }, focus: { r: 0, c: 0 } })
  }

  const tabMenu = (event: ReactMouseEvent, index: number) => {
    event.preventDefault()
    const target = book.sheets[index]
    setActive(index)
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    setMenu({
      at: { x: event.type === 'contextmenu' ? event.clientX : box.left, y: box.top - 8 },
      entries: [
        { label: 'Rename', icon: <Pen />, onClick: () => setDialog(<NameDialog title="Rename sheet" initial={target.name} action="Rename" onClose={() => setDialog(null)} onSubmit={value => { const clean = value.replace(/[[\]:*?/\\]/g, '').slice(0, 31); if (!clean || bookRef.current.sheets.some(s => s.id !== target.id && s.name.toLowerCase() === clean.toLowerCase())) return; commit(renameSheet(bookRef.current, target.id, clean)) }} />) },
        { label: 'Duplicate', icon: <Copy />, onClick: () => { const copySheet = { ...structuredClone(target), id: makeSheet('x').id, name: `Copy of ${target.name}`.slice(0, 31) }; const sheets = [...bookRef.current.sheets]; sheets.splice(index + 1, 0, copySheet); commit({ sheets }); setActive(index + 1) } },
        { label: 'Move left', disabled: index === 0, onClick: () => { const sheets = [...bookRef.current.sheets]; [sheets[index - 1], sheets[index]] = [sheets[index], sheets[index - 1]]; commit({ sheets }); setActive(index - 1) } },
        { label: 'Move right', disabled: index === book.sheets.length - 1, onClick: () => { const sheets = [...bookRef.current.sheets]; [sheets[index + 1], sheets[index]] = [sheets[index], sheets[index + 1]]; commit({ sheets }); setActive(index + 1) } },
        'divider',
        { label: 'Delete', icon: <Trash2 />, danger: true, disabled: book.sheets.length === 1, onClick: () => setDialog(<Dialog title={`Delete ${target.name}?`} onClose={() => setDialog(null)} footer={<><button type="button" className={buttonClass.ghost} onClick={() => setDialog(null)}>Cancel</button><button type="button" className={buttonClass.danger} onClick={() => { setDialog(null); commit({ sheets: bookRef.current.sheets.filter(s => s.id !== target.id) }); setActive(i => Math.max(0, Math.min(i, bookRef.current.sheets.length - 2))) }}>Delete</button></>}><p className="text-[13px] text-muted-foreground">Formulas on other sheets that use it will show #REF!. You can undo this.</p></Dialog>) },
      ],
    })
  }

  /* ── downloads ───────────────────────────────────────────────────── */

  const fileName = (name.trim() || 'Untitled spreadsheet').replace(/[\\/:*?"<>|]+/g, ' ').trim()
  const exportAs = (kind: 'xlsx' | 'csv' | 'tsv') => {
    void persist(bookRef.current)
    void download({
      name: kind === 'xlsx' ? `${fileName}.xlsx` : `${fileName}${book.sheets.length > 1 ? ` - ${sheet.name}` : ''}.${kind}`,
      kind: 'file',
      project: `drive:${item.id}`,
      compressible: false,
      title: kind === 'xlsx' ? 'Download as Excel' : `Download ${sheet.name} as ${kind.toUpperCase()}`,
      produce: async report => {
        report(0.3, 'Writing your spreadsheet…')
        if (kind === 'xlsx') return workbookToXlsx(bookRef.current)
        const text = toCSV(sheet, evaluator, kind === 'tsv' ? '\t' : ',')
        return new Blob([`﻿${text}`], { type: kind === 'tsv' ? 'text/tab-separated-values' : 'text/csv' })
      },
    })
  }

  const commitName = () => { const next = name.trim() || 'Untitled spreadsheet'; setName(next); if (next !== item.name) updateItem(item.id, { name: next }) }
  const done = () => { if (editing) commitEdit(); void persist(bookRef.current).then(() => navigate(item.parentId ? `/drive/folder/${item.parentId}` : '/drive')) }

  /* ── selection stats ─────────────────────────────────────────────── */

  const stats = useMemo(() => {
    if (r1 === r2 && c1 === c2) return null
    let sum = 0, count = 0, filled = 0
    const maxR = Math.min(r2, usedRows(sheet) - 1), maxC = Math.min(c2, usedCols(sheet) - 1)
    for (let r = r1; r <= maxR; r++) for (let c = c1; c <= maxC; c++) {
      const key = addr(r, c)
      if (!sheet.cells[key] || sheet.cells[key].v === '') continue
      filled++
      const value = evaluator.value(sheet, key)
      if (typeof value === 'number') { sum += value; count++ }
    }
    return { sum, count, filled, avg: count ? sum / count : 0 }
  }, [c1, c2, evaluator, r1, r2, sheet])

  /* ── render ──────────────────────────────────────────────────────── */

  const overlay = (range: ReturnType<typeof rangeOf>) => {
    const top = HEADER_H + range.r1 * ROW_HEIGHT + (range.r1 < frozen ? scroll.top : 0)
    const bottomRow = range.r2 < frozen ? HEADER_H + (range.r2 + 1) * ROW_HEIGHT + scroll.top : HEADER_H + (range.r2 + 1) * ROW_HEIGHT
    return { left: HEADER_W + lefts[range.c1], top, width: lefts[Math.min(range.c2 + 1, lefts.length - 1)] - lefts[range.c1], height: Math.max(ROW_HEIGHT, bottomRow - top) }
  }
  const selBox = overlay({ r1, r2, c1, c2 })
  const anchorBox = overlay({ r1: sel.anchor.r, r2: sel.anchor.r, c1: sel.anchor.c, c2: sel.anchor.c })
  const fillBox = fill ? overlay(rangeOf(fill)) : null
  const editBox = editing ? overlay({ r1: editing.r, r2: editing.r, c1: editing.c, c2: editing.c }) : null
  const editingStyle = editing ? sheet.cells[addr(editing.r, editing.c)]?.s : undefined
  const barValue = editing ? editing.draft : raw(sel.anchor)
  const fmtValue: NumFmt = activeStyle.fmt ?? 'auto'
  const toolbarStyle = 'flex h-8 min-w-8 shrink-0 items-center justify-center rounded-md px-1.5 transition-colors'

  const tb = (label: string, onClick: () => void, children: ReactNode, on = false) => (
    <button type="button" aria-label={label} title={label} onMouseDown={event => event.preventDefault()} onClick={onClick} className={`${toolbarStyle} ${on ? 'bg-primary/[0.18] text-primary' : 'text-foreground/85 hover:bg-white/[0.08]'}`}>{children}</button>
  )
  const divider = <span className="mx-1 h-5 w-px shrink-0 bg-white/[0.1]" />
  const alignGlyph = (kind: 'left' | 'center' | 'right') => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">{kind === 'left' ? <><path d="M4 6h16" /><path d="M4 10h10" opacity=".6" /><path d="M4 14h16" /><path d="M4 18h10" opacity=".6" /></> : kind === 'center' ? <><path d="M4 6h16" /><path d="M7 10h10" opacity=".6" /><path d="M4 14h16" /><path d="M7 18h10" opacity=".6" /></> : <><path d="M4 6h16" /><path d="M10 10h10" opacity=".6" /><path d="M4 14h16" /><path d="M10 18h10" opacity=".6" /></>}</svg>

  const renderedRows: ReactNode[] = []
  for (let r = firstRow; r <= lastRow; r++) {
    renderedRows.push(<GridRow key={r} sheet={sheet} row={r} cols={sheet.cols} lefts={lefts} widths={widths} evaluator={evaluator} version={version} selectedRow={r >= r1 && r <= r2} style={{ position: 'absolute', top: HEADER_H + r * ROW_HEIGHT, left: 0 }} />)
  }

  const selectionBox = rangeOf(sel)
  const selectionLabel = selectionBox.r1 === selectionBox.r2 && selectionBox.c1 === selectionBox.c2
    ? addr(selectionBox.r1, selectionBox.c1)
    : `${addr(selectionBox.r1, selectionBox.c1)}:${addr(selectionBox.r2, selectionBox.c2)}`
  const sheetsEmpty = book.sheets.every(other => Object.keys(other.cells).length === 0)

  return (
    <main className="mac-ui flex h-[100dvh] flex-col overflow-hidden text-foreground">
      {/* Top bar */}
      <header className="mac-menubar flex h-14 shrink-0 items-center gap-1.5 border-b border-white/[0.06] px-2 sm:gap-2 sm:px-3">
        <button type="button" onClick={done} aria-label="Back to Drive" title="Back to Drive" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-white/[0.08]"><AppMark kind="sheet" size={26} /></button>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 items-center gap-1">
            <input value={name} onChange={event => setName(event.target.value)} onBlur={commitName} onKeyDown={event => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }} aria-label="Spreadsheet name" className="h-7 min-w-0 max-w-[420px] flex-1 truncate rounded-md bg-transparent px-1.5 text-[15px] font-medium outline-none hover:bg-white/[0.05] focus:bg-white/[0.07]" />
            <button type="button" onClick={() => { const next = !starred; setStarred(next); updateItem(item.id, { starred: next }, false) }} aria-label={starred ? 'Remove from Starred' : 'Add to Starred'} title={starred ? 'Remove from Starred' : 'Add to Starred'} className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-white/[0.08] ${starred ? 'text-primary' : 'text-muted-foreground'}`}><Star className="h-4 w-4" /></button>
            <SaveState state={saveState} />
          </div>
          <span className="hidden px-1.5 text-[11px] text-muted-foreground sm:block">Spyda Sheets · {book.sheets.length} sheet{book.sheets.length === 1 ? '' : 's'}</span>
        </div>
        <ToolAssistButton open={assistOpen} busy={assist.busy} onClick={() => setAssistOpen(open => !open)} />
        <SpydaSelect
          ariaLabel="Download"
          value={'' as string}
          placeholder="Download"
          onChange={value => exportAs(value as 'xlsx')}
          options={[
            { value: 'xlsx', label: 'Microsoft Excel', hint: '.xlsx' },
            { value: 'csv', label: 'This sheet as CSV', hint: '.csv' },
            { value: 'tsv', label: 'This sheet as TSV', hint: '.tsv' },
          ]}
          menuWidth={230}
          className="h-9 shrink-0 rounded-lg bg-primary px-3 text-[12px] font-semibold text-primary-foreground hover:bg-primary/90 [&_span]:text-primary-foreground"
        />
        <button type="button" onClick={done} aria-label="Done" title="Save and go back to Drive" className="spyda-glass inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-semibold hover:bg-white/[0.08] sm:px-3"><LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Done</span></button>
      </header>

      {/* Toolbar */}
      <div className="mac-toolbar shrink-0 border-b border-white/[0.06] px-2 py-1.5 lg:px-3">
        <div className="mx-auto flex w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-white/[0.07] bg-white/[0.04] px-1.5 py-1 [scrollbar-width:none]">
          {tb('Undo (Ctrl+Z)', undo, <Undo2 className="h-4 w-4" />)}
          {tb('Redo (Ctrl+Y)', redo, <Redo2 className="h-4 w-4" />)}
          {divider}
          <SpydaSelect ariaLabel="Currency" value={fmtValue === 'currency' ? activeStyle.cur ?? '$' : ''} placeholder={activeStyle.cur ?? '$'} onChange={cur => setFormat('currency', { cur, dp: activeStyle.dp ?? 2 })} options={['$', '₦', '€', '£', '¥'].map(cur => ({ value: cur, label: `${cur} Currency` }))} menuWidth={150} className="h-8 w-[46px] shrink-0 justify-center rounded-md bg-transparent px-1.5 text-[13px] font-semibold hover:bg-white/[0.08]" />
          {tb('Format as percent', () => setFormat('percent', { dp: activeStyle.dp ?? 0 }), <span className="text-[13px] font-semibold">%</span>, fmtValue === 'percent')}
          {tb('Fewer decimal places', () => stepDecimals(-1), <span className="font-mono text-[11px]">.0←</span>)}
          {tb('More decimal places', () => stepDecimals(1), <span className="font-mono text-[11px]">.00→</span>)}
          <SpydaSelect ariaLabel="Number format" value={fmtValue} onChange={fmt => setFormat(fmt)} options={[{ value: 'auto', label: 'Automatic' }, { value: 'number', label: 'Number', hint: '1,000.12' }, { value: 'currency', label: 'Currency', hint: '$1,000.12' }, { value: 'percent', label: 'Percent', hint: '10.12%' }, { value: 'date', label: 'Date', hint: '2026-09-26' }, { value: 'text', label: 'Plain text' }] as Array<{ value: NumFmt; label: string; hint?: string }>} menuWidth={200} className="h-8 w-[96px] shrink-0 rounded-md bg-transparent px-2 text-[12px] hover:bg-white/[0.08]" />
          {divider}
          {tb('Bold (Ctrl+B)', () => toggle('b'), <TextBold className="h-4 w-4" />, !!activeStyle.b)}
          {tb('Italic (Ctrl+I)', () => toggle('i'), <TextItalic className="h-4 w-4" />, !!activeStyle.i)}
          {tb('Underline (Ctrl+U)', () => toggle('u'), <TextUnderline className="h-4 w-4" />, !!activeStyle.u)}
          {tb('Strikethrough', () => toggle('s'), <TextStrike className="h-4 w-4" />, !!activeStyle.s)}
          <span className="flex shrink-0 items-center px-1"><ColorSwatch value={activeStyle.color ?? '#202124'} label="Text colour" size={22} onChange={hex => styleRange(style => ({ ...style, color: hex && hex.toUpperCase() !== '#202124' ? hex : undefined }))} /></span>
          <span className="flex shrink-0 items-center gap-1 px-1" title="Fill colour"><PaintRoller className="h-3.5 w-3.5 text-muted-foreground" /><ColorSwatch value={activeStyle.fill ?? null} label="Fill colour" allowNone size={22} onChange={hex => styleRange(style => ({ ...style, fill: hex ?? undefined }))} /></span>
          {divider}
          {tb('Align left', () => styleRange(style => ({ ...style, align: 'left' })), alignGlyph('left'), activeStyle.align === 'left')}
          {tb('Align centre', () => styleRange(style => ({ ...style, align: 'center' })), alignGlyph('center'), activeStyle.align === 'center')}
          {tb('Align right', () => styleRange(style => ({ ...style, align: 'right' })), alignGlyph('right'), activeStyle.align === 'right')}
          {tb('Wrap text', () => toggle('wrap'), <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 18h6" /><path d="M4 12h13a3 3 0 0 1 0 6h-3" /><path d="M15.5 16l-2 2 2 2" /></svg>, !!activeStyle.wrap)}
          {divider}
          {tb(frozen ? 'Unfreeze the top row' : 'Freeze the top row', () => editSheet(() => ({ frozenRows: frozen ? 0 : 1 })), <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 9.5h16" strokeWidth="2.4" /><path d="M10 9.5V20" opacity=".5" /></svg>, frozen > 0)}
          {tb(`Sort A → Z by column ${colName(sel.focus.c)}`, () => sortBy(sel.focus.c, false), <SortVertical className="h-4 w-4" />)}
          <SpydaSelect ariaLabel="Functions" value={'' as string} placeholder="Σ" onChange={insertFunction} options={['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN', 'MEDIAN'].map(fn => ({ value: fn, label: fn }))} menuWidth={150} className="h-8 w-[46px] shrink-0 justify-center rounded-md bg-transparent px-1.5 text-[14px] hover:bg-white/[0.08]" />
        </div>
      </div>

      {/* Formula bar */}
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-white/[0.06] bg-[#111214]/80 px-2 sm:px-3">
        <input
          key={rangeLabel(sel)}
          defaultValue={rangeLabel(sel)}
          aria-label="Cell address"
          onFocus={event => event.currentTarget.select()}
          onKeyDown={event => {
            if (event.key !== 'Enter') return
            const [a, b] = event.currentTarget.value.toUpperCase().split(':')
            const p = parseAddr(a ?? ''), q = b ? parseAddr(b) : p
            if (p && q) { setSel({ anchor: { r: p.row, c: p.col }, focus: { r: q.row, c: q.col } }); reveal({ r: q.row, c: q.col }); focusGrid() }
          }}
          className="h-7 w-[84px] shrink-0 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 text-center font-mono text-[12px] outline-none focus:border-primary/60 sm:w-[104px]"
        />
        <span className="shrink-0 font-serif text-[15px] italic text-muted-foreground">fx</span>
        <div className="relative min-w-0 flex-1">
          <input
            ref={barInput}
            value={barValue}
            aria-label="Formula"
            onFocus={() => { if (!editing) startEdit(sel.anchor, undefined, 'bar') }}
            onChange={event => setEditing({ r: editing?.r ?? sel.anchor.r, c: editing?.c ?? sel.anchor.c, draft: event.target.value, caret: event.target.selectionStart ?? undefined, origin: 'bar' })}
            onSelect={event => { const caret = event.currentTarget.selectionStart; if (editing && caret != null && caret !== editing.caret) setEditing({ ...editing, caret }) }}
            onKeyDown={onEditorKey}
            className="h-7 w-full rounded-md bg-transparent px-2 font-mono text-[13px] outline-none focus:bg-white/[0.05]"
          />
          {editing?.origin === 'bar' ? <FnSuggestions draft={editing.draft} onPick={acceptSuggestion} /> : null}
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
      {/* Grid */}
      <section className="relative min-h-0 min-w-0 flex-1 bg-white">
        <div ref={scroller} className="absolute inset-0 overflow-auto slim-scroll overscroll-contain" onContextMenu={onCellMenu}>
          <div
            ref={grid}
            role="grid"
            aria-label={`${sheet.name} cells`}
            aria-rowcount={sheet.rows}
            aria-colcount={sheet.cols}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onDoubleClick={event => { if ((event.target as HTMLElement).closest('[data-header], [data-editor]')) return; const pos = cellAt(event.clientX, event.clientY); select(pos); startEdit(pos) }}
            className="relative select-none font-[Arial,sans-serif] text-[13px] text-[#202124] outline-none"
            style={{ width: HEADER_W + totalWidth, height: HEADER_H + sheet.rows * ROW_HEIGHT + 56, touchAction: 'pan-x pan-y' }}
          >
            {/* Sticky header: column letters and frozen rows */}
            <div className="sticky top-0 z-20" style={{ width: HEADER_W + totalWidth }}>
              <div className="flex" style={{ height: HEADER_H }}>
                <button type="button" data-header aria-label="Select all" onPointerDown={event => { event.preventDefault(); event.stopPropagation(); setSel({ anchor: { r: 0, c: 0 }, focus: { r: sheet.rows - 1, c: sheet.cols - 1 } }); focusGrid() }} className="sticky left-0 z-10 shrink-0 border-b border-r border-[#c4c7c5] bg-[#f8f9fa]" style={{ width: HEADER_W, height: HEADER_H }} />
                {widths.map((width, c) => (
                  <div key={c} data-header onPointerDown={event => { event.stopPropagation(); headerDown(event, 'col', c) }} onContextMenu={event => { event.stopPropagation(); headerDown(event as unknown as ReactPointerEvent, 'col', c); onCellMenu(event) }} className={`relative flex shrink-0 items-center justify-center border-b border-r border-[#c4c7c5] text-[11px] ${c >= c1 && c <= c2 ? 'bg-[#d3e3fd] font-semibold text-[#0b57d0]' : 'bg-[#f8f9fa] text-[#5f6368]'}`} style={{ width, height: HEADER_H }}>
                    {colName(c)}
                    <span onPointerDown={event => startResize(event, c)} onDoubleClick={event => { event.stopPropagation(); autoFit(c) }} className="absolute -right-[3px] top-0 z-10 h-full w-[6px] cursor-col-resize hover:bg-[#1a73e8]/60" />
                  </div>
                ))}
              </div>
              {Array.from({ length: frozen }, (_, r) => <GridRow key={`f${r}`} sheet={sheet} row={r} cols={sheet.cols} lefts={lefts} widths={widths} evaluator={evaluator} version={version} selectedRow={r >= r1 && r <= r2} style={{ boxShadow: r === frozen - 1 ? '0 2px 0 #c4c7c5' : undefined, background: '#fff' }} />)}
            </div>
            {renderedRows}

            <textarea
              ref={sink}
              aria-label={`Cell ${addr(sel.anchor.r, sel.anchor.c)}`}
              autoCapitalize="off"
              autoComplete="off"
              spellCheck={false}
              onKeyDown={onGridKey}
              onInput={onSinkInput}
              className="pointer-events-none absolute resize-none overflow-hidden border-0 bg-transparent p-0 text-transparent caret-transparent opacity-0 outline-none"
              style={{ left: anchorBox.left, top: anchorBox.top, width: 2, height: 2 }}
            />
            {/* Selection */}
            <div className="pointer-events-none absolute border border-[#1a73e8] bg-[#1a73e8]/[0.08]" style={{ ...selBox, zIndex: r1 < frozen ? 25 : 12 }} />
            <div className="pointer-events-none absolute border-2 border-[#1a73e8]" style={{ ...anchorBox, zIndex: sel.anchor.r < frozen ? 26 : 13 }} />
            {fillBox ? <div className="pointer-events-none absolute border border-dashed border-[#5f6368]" style={{ ...fillBox, zIndex: 14 }} /> : null}
            {!editing ? <span data-fill className="absolute h-[9px] w-[9px] cursor-crosshair border-2 border-white bg-[#1a73e8]" style={{ left: selBox.left + selBox.width - 5, top: selBox.top + selBox.height - 5, zIndex: r2 < frozen ? 27 : 14 }} /> : null}

            {/* In-cell editor */}
            {editing && editBox ? (
              <div data-editor className="absolute" style={{ left: editBox.left, top: editBox.top, minWidth: editBox.width, zIndex: 30 }}>
                <textarea
                  ref={cellInput}
                  value={editing.draft}
                  readOnly={editing.origin === 'bar'}
                  onChange={event => setEditing({ ...editing, draft: event.target.value, caret: event.target.selectionStart ?? undefined, origin: 'cell' })}
                  onSelect={event => { const caret = event.currentTarget.selectionStart; if (caret !== editing.caret && document.activeElement === event.currentTarget) setEditing({ ...editing, caret }) }}
                  onKeyDown={onEditorKey}
                  onBlur={event => { if (dragging.current === 'ref' || event.relatedTarget === barInput.current) return; if (!(event.relatedTarget as HTMLElement | null)?.closest('[data-editor]')) commitEdit() }}
                  spellCheck={false}
                  rows={1}
                  className="block resize-none overflow-hidden border-2 border-[#1a73e8] bg-white px-[4px] py-0 leading-[20px] text-[#202124] shadow-[0_2px_8px_rgba(0,0,0,0.25)] outline-none"
                  style={{ width: Math.max(editBox.width, Math.min(480, editing.draft.length * 8 + 24)), height: Math.max(ROW_HEIGHT, (editing.draft.split('\n').length) * 20 + 4), fontWeight: editingStyle?.b ? 700 : undefined, fontStyle: editingStyle?.i ? 'italic' : undefined, fontFamily: editing.draft.startsWith('=') ? 'ui-monospace, monospace' : undefined }}
                />
                {editing.origin === 'cell' ? <FnSuggestions draft={editing.draft} onPick={acceptSuggestion} /> : null}
              </div>
            ) : null}

            <div className="absolute flex items-center gap-2 px-3" style={{ top: HEADER_H + sheet.rows * ROW_HEIGHT + 12, left: scroll.left }}>
              <button type="button" data-header onPointerDown={event => event.stopPropagation()} onClick={() => editSheet(() => ({ rows: sheet.rows + 100 }))} className="h-8 rounded-md border border-[#dadce0] bg-white px-3 text-[12px] font-medium text-[#3c4043] hover:bg-[#f1f3f4]">Add 100 more rows</button>
              <button type="button" data-header onPointerDown={event => event.stopPropagation()} onClick={() => editSheet(() => ({ cols: sheet.cols + 5 }))} className="h-8 rounded-md border border-[#dadce0] bg-white px-3 text-[12px] font-medium text-[#3c4043] hover:bg-[#f1f3f4]">Add 5 columns</button>
            </div>
          </div>
        </div>
      </section>
      <ToolAssistPanel open={assistOpen} onClose={() => setAssistOpen(false)} assist={assist} copy={ASSIST_COPY} blank={sheetsEmpty} context={`Working on ${sheet.name}, ${selectionLabel}`} />
      </div>

      {/* Sheet tabs and stats */}
      <footer className="flex h-11 shrink-0 items-center gap-1 border-t border-white/[0.06] bg-[#111214] px-2">
        <button type="button" onClick={addSheet} aria-label="Add sheet" title="Add sheet" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-white/[0.08]"><Plus className="h-4 w-4" /></button>
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="Sheets">
          {book.sheets.map((s, index) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={index === active}
              onClick={() => { if (editing) commitEdit(); setActive(index); setSel({ anchor: { r: 0, c: 0 }, focus: { r: 0, c: 0 } }) }}
              onDoubleClick={event => tabMenu(event, index)}
              onContextMenu={event => tabMenu(event, index)}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium transition-colors ${index === active ? 'bg-primary/[0.16] text-primary' : 'text-muted-foreground hover:bg-white/[0.06] hover:text-foreground'}`}
            >
              {s.name}
              {index === active ? <span onClick={event => { event.stopPropagation(); tabMenu(event, index) }} className="-mr-1 flex h-5 w-5 items-center justify-center rounded hover:bg-white/[0.1]"><ChevronDown className="h-3 w-3" /></span> : null}
            </button>
          ))}
        </div>
        {stats ? (
          <div className="hidden shrink-0 items-center gap-4 pr-2 text-[12px] text-muted-foreground md:flex">
            {stats.count ? <><span>Sum: <b className="text-foreground">{formatValue(stats.sum, activeStyle)}</b></span><span>Average: <b className="text-foreground">{formatValue(stats.avg, activeStyle)}</b></span></> : null}
            <span>Count: <b className="text-foreground">{stats.filled}</b></span>
          </div>
        ) : null}
      </footer>

      {menu ? <PopMenu at={menu.at} entries={menu.entries} onClose={() => setMenu(null)} width={250} /> : null}
      {dialog}
    </main>
  )
}

