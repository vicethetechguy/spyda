/**
 * Spyda Sheets: the workbook model and its formula engine.
 *
 * Cells are keyed by their A1 address and hold what the user typed (`v`);
 * a value starting with "=" is a formula. Values are worked out on demand
 * by `Evaluator`, which remembers results until the workbook changes and
 * reports circular references instead of looping.
 */

export type NumFmt = 'auto' | 'number' | 'currency' | 'percent' | 'date' | 'text'

export type CellStyle = {
  b?: boolean
  i?: boolean
  u?: boolean
  s?: boolean
  color?: string
  fill?: string
  align?: 'left' | 'center' | 'right'
  fmt?: NumFmt
  /** Decimal places for number, currency and percent. */
  dp?: number
  /** Currency symbol. */
  cur?: string
  wrap?: boolean
  size?: number
}

export type Cell = { v: string; s?: CellStyle }

export type Sheet = {
  id: string
  name: string
  cells: Record<string, Cell>
  rows: number
  cols: number
  colWidths: Record<number, number>
  frozenRows?: number
}

export type Workbook = { sheets: Sheet[] }

export class SheetError {
  code: '#DIV/0!' | '#VALUE!' | '#REF!' | '#NAME?' | '#N/A' | '#NUM!' | '#CIRC!' | '#ERROR!'
  constructor(code: SheetError['code']) { this.code = code }
  toString() { return this.code }
}

export type Scalar = number | string | boolean | SheetError | null
type RangeValue = { range: Scalar[][] }
type Value = Scalar | RangeValue

export const DEFAULT_COL_WIDTH = 104
export const ROW_HEIGHT = 24

/* ── addresses ─────────────────────────────────────────────────────── */

export function colName(index: number) {
  let name = ''
  let n = index + 1
  while (n > 0) { const rem = (n - 1) % 26; name = String.fromCharCode(65 + rem) + name; n = Math.floor((n - 1) / 26) }
  return name
}

export function colIndex(name: string) {
  let n = 0
  for (const char of name.toUpperCase()) n = n * 26 + (char.charCodeAt(0) - 64)
  return n - 1
}

export const addr = (row: number, col: number) => `${colName(col)}${row + 1}`

export function parseAddr(key: string): { row: number; col: number } | null {
  const match = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(key.trim())
  if (!match) return null
  const row = Number(match[2]) - 1
  if (row < 0) return null
  return { row, col: colIndex(match[1]) }
}

export function makeSheet(name: string, id = `sh-${Math.random().toString(36).slice(2, 9)}`, rows = 100, cols = 26): Sheet {
  return { id, name, cells: {}, rows, cols, colWidths: {}, frozenRows: 0 }
}

export function makeWorkbook(): Workbook {
  return { sheets: [makeSheet('Sheet1')] }
}

/* ── literals ──────────────────────────────────────────────────────── */

const EXCEL_EPOCH = Date.UTC(1899, 11, 30)

export function dateToSerial(date: Date) {
  return (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - EXCEL_EPOCH) / 86_400_000 + (date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds()) / 86_400
}

export function serialToDate(serial: number) {
  const ms = EXCEL_EPOCH + Math.round(serial * 86_400_000)
  const date = new Date(ms)
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds())
}

/** What a typed value means: number, percent, money, boolean, date or text. */
export function parseLiteral(raw: string): { value: Scalar; hint?: NumFmt } {
  const text = raw.trim()
  if (text === '') return { value: null }
  if (/^(true|false)$/i.test(text)) return { value: text.toLowerCase() === 'true' }
  const plain = text.replace(/,(?=\d{3}(\D|$))/g, '')
  if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(plain)) return { value: Number(plain) }
  const percent = /^([-+]?(\d+\.?\d*|\.\d+))\s*%$/.exec(plain)
  if (percent) return { value: Number(percent[1]) / 100, hint: 'percent' }
  const money = /^([-+]?)([$€£₦¥])\s?(\d+\.?\d*|\.\d+)$/.exec(plain)
  if (money) return { value: Number(money[1] + money[3]), hint: 'currency' }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  if (iso) return { value: dateToSerial(new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))), hint: 'date' }
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)
  if (us) return { value: dateToSerial(new Date(Number(us[3]), Number(us[1]) - 1, Number(us[2]))), hint: 'date' }
  return { value: text }
}

/* ── formula parsing ───────────────────────────────────────────────── */

type Token =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'ref'; v: string; sheet?: string }
  | { t: 'name'; v: string }
  | { t: 'op'; v: string }
  | { t: 'err'; v: string }

const REF_BODY = String.raw`\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}`
const SHEET_PREFIX = String.raw`(?:'((?:[^']|'')+)'|([A-Za-z_][\w.]*))!`

function tokenize(src: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  const refAt = new RegExp(`^(?:${SHEET_PREFIX})?(${REF_BODY})(?![\\w(])`)
  while (i < src.length) {
    const char = src[i]
    if (/\s/.test(char)) { i++; continue }
    if (char === '"') {
      let value = ''
      i++
      while (i < src.length) {
        if (src[i] === '"' && src[i + 1] === '"') { value += '"'; i += 2; continue }
        if (src[i] === '"') break
        value += src[i++]
      }
      if (src[i] !== '"') throw new SheetError('#ERROR!')
      i++
      tokens.push({ t: 'str', v: value })
      continue
    }
    if (char === '#') {
      const match = /^#(DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!)/.exec(src.slice(i))
      if (!match) throw new SheetError('#ERROR!')
      tokens.push({ t: 'err', v: match[0] }); i += match[0].length; continue
    }
    const rest = src.slice(i)
    const num = /^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(rest)
    if (num && !/^[A-Za-z_]/.test(rest.slice(num[0].length))) { tokens.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue }
    const ref = refAt.exec(rest)
    if (ref) {
      const sheet = ref[1] ? ref[1].replace(/''/g, "'") : ref[2]
      tokens.push({ t: 'ref', v: ref[3].toUpperCase(), sheet }); i += ref[0].length; continue
    }
    const name = /^[A-Za-z_][\w.]*/.exec(rest)
    if (name) { tokens.push({ t: 'name', v: name[0].toUpperCase() }); i += name[0].length; continue }
    const op = /^(<>|<=|>=|[-+*/^&=<>(),:%;])/.exec(rest)
    if (op) { tokens.push({ t: 'op', v: op[0] === ';' ? ',' : op[0] }); i += op[0].length; continue }
    throw new SheetError('#ERROR!')
  }
  return tokens
}

export type Node =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'err'; v: SheetError }
  | { t: 'ref'; sheet?: string; row: number; col: number }
  | { t: 'range'; sheet?: string; r1: number; c1: number; r2: number; c2: number }
  | { t: 'fn'; name: string; args: Node[] }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'neg'; a: Node }
  | { t: 'pct'; a: Node }

const ERROR_CODES: Record<string, SheetError['code']> = { '#DIV/0!': '#DIV/0!', '#VALUE!': '#VALUE!', '#REF!': '#REF!', '#NAME?': '#NAME?', '#N/A': '#N/A', '#NUM!': '#NUM!' }

function refNode(text: string, sheet?: string): Node {
  if (text.includes(':')) {
    const [a, b] = text.split(':')
    const colOnly = /^\$?[A-Z]+$/
    if (colOnly.test(a) && colOnly.test(b)) {
      const c1 = colIndex(a.replace('$', '')), c2 = colIndex(b.replace('$', ''))
      return { t: 'range', sheet, r1: 0, c1: Math.min(c1, c2), r2: Number.POSITIVE_INFINITY, c2: Math.max(c1, c2) }
    }
    const p = parseAddr(a), q = parseAddr(b)
    if (!p || !q) return { t: 'err', v: new SheetError('#REF!') }
    return { t: 'range', sheet, r1: Math.min(p.row, q.row), c1: Math.min(p.col, q.col), r2: Math.max(p.row, q.row), c2: Math.max(p.col, q.col) }
  }
  const p = parseAddr(text)
  return p ? { t: 'ref', sheet, row: p.row, col: p.col } : { t: 'err', v: new SheetError('#REF!') }
}

/** Parses a formula body (without the leading "="). */
export function parseFormula(src: string): Node {
  const tokens = tokenize(src)
  let pos = 0
  const peek = () => tokens[pos]
  const isOp = (v: string) => peek()?.t === 'op' && (peek() as { v: string }).v === v
  const expect = (v: string) => { if (!isOp(v)) throw new SheetError('#ERROR!'); pos++ }

  const PREC: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 }

  function primary(): Node {
    const token = tokens[pos++]
    if (!token) throw new SheetError('#ERROR!')
    if (token.t === 'num') return { t: 'num', v: token.v }
    if (token.t === 'str') return { t: 'str', v: token.v }
    if (token.t === 'err') return { t: 'err', v: new SheetError(ERROR_CODES[token.v] ?? '#ERROR!') }
    if (token.t === 'ref') return refNode(token.v, token.sheet)
    if (token.t === 'name') {
      if (isOp('(')) {
        pos++
        const args: Node[] = []
        if (!isOp(')')) {
          for (;;) {
            args.push(isOp(',') || isOp(')') ? { t: 'str', v: '' } : expression(0))
            if (isOp(',')) { pos++; continue }
            break
          }
        }
        expect(')')
        return { t: 'fn', name: token.v, args }
      }
      if (token.v === 'TRUE' || token.v === 'FALSE') return { t: 'bool', v: token.v === 'TRUE' }
      return { t: 'err', v: new SheetError('#NAME?') }
    }
    if (token.t === 'op') {
      if (token.v === '(') { const inner = expression(0); expect(')'); return inner }
      if (token.v === '-') return { t: 'neg', a: unary() }
      if (token.v === '+') return unary()
    }
    throw new SheetError('#ERROR!')
  }

  function unary(): Node {
    let node = primary()
    while (isOp('%')) { pos++; node = { t: 'pct', a: node } }
    return node
  }

  function expression(min: number): Node {
    let left = unary()
    for (;;) {
      const token = peek()
      if (!token || token.t !== 'op' || !(token.v in PREC)) break
      const prec = PREC[token.v]
      if (prec < min) break
      pos++
      // ^ is right-associative; everything else is left-associative.
      const right = expression(token.v === '^' ? prec : prec + 1)
      left = { t: 'bin', op: token.v, a: left, b: right }
    }
    return left
  }

  const node = expression(0)
  if (pos !== tokens.length) throw new SheetError('#ERROR!')
  return node
}

/* ── evaluation ────────────────────────────────────────────────────── */

const isErr = (value: unknown): value is SheetError => value instanceof SheetError
const isRange = (value: Value): value is RangeValue => typeof value === 'object' && value !== null && 'range' in value

function toNumber(value: Scalar): number | SheetError {
  if (isErr(value)) return value
  if (value === null) return 0
  if (typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 1 : 0
  const parsed = parseLiteral(value).value
  return typeof parsed === 'number' ? parsed : new SheetError('#VALUE!')
}

function toText(value: Scalar): string | SheetError {
  if (isErr(value)) return value
  if (value === null) return ''
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'number') return formatGeneral(value)
  return value
}

function toBool(value: Scalar): boolean | SheetError {
  if (isErr(value)) return value
  if (typeof value === 'boolean') return value
  if (value === null) return false
  if (typeof value === 'number') return value !== 0
  if (/^true$/i.test(value)) return true
  if (/^false$/i.test(value)) return false
  return new SheetError('#VALUE!')
}

function compare(a: Scalar, b: Scalar): number {
  const na = a === null ? (typeof b === 'string' ? '' : 0) : a
  const nb = b === null ? (typeof a === 'string' ? '' : 0) : b
  if (typeof na === 'number' && typeof nb === 'number') return na - nb
  if (typeof na === 'boolean' && typeof nb === 'boolean') return Number(na) - Number(nb)
  // Excel's order across types: numbers < text < booleans.
  const rank = (v: Scalar) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2)
  if (rank(na) !== rank(nb)) return rank(na) - rank(nb)
  return String(na).toLowerCase().localeCompare(String(nb).toLowerCase())
}

/** Criteria such as ">10", "<>x", "apple" or 5, for SUMIF and COUNTIF. */
function matcher(criteria: Scalar): (value: Scalar) => boolean {
  if (typeof criteria === 'number' || typeof criteria === 'boolean') return value => value === criteria || (typeof value === 'string' && parseLiteral(value).value === criteria)
  const text = criteria === null || isErr(criteria) ? '' : criteria
  const match = /^(<>|<=|>=|=|<|>)?(.*)$/.exec(text)!
  const op = match[1] ?? '='
  const target = parseLiteral(match[2]).value
  const wildcard = typeof target === 'string' && /[*?]/.test(target)
  const pattern = wildcard ? new RegExp(`^${String(target).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i') : null
  return value => {
    if (pattern) { const ok = typeof value === 'string' && pattern.test(value); return op === '<>' ? !ok : ok }
    if (target === null) return op === '<>' ? value !== null && value !== '' : value === null || value === ''
    if ((typeof target === 'number') !== (typeof value === 'number') && op !== '=' && op !== '<>') return false
    const diff = compare(value, target)
    switch (op) {
      case '<>': return diff !== 0
      case '<': return diff < 0
      case '>': return diff > 0
      case '<=': return diff <= 0
      case '>=': return diff >= 0
      default: return diff === 0 && (typeof value === typeof target || value === null)
    }
  }
}

function flatten(values: Value[]): Scalar[] {
  const out: Scalar[] = []
  for (const value of values) {
    if (isRange(value)) for (const row of value.range) out.push(...row)
    else out.push(value)
  }
  return out
}

/** Numbers for SUM-style functions: ranges skip text and blanks, direct arguments are coerced. */
function numbers(values: Value[]): number[] | SheetError {
  const out: number[] = []
  for (const value of values) {
    if (isRange(value)) {
      for (const row of value.range) for (const cell of row) {
        if (isErr(cell)) return cell
        if (typeof cell === 'number') out.push(cell)
      }
    } else {
      const n = toNumber(value)
      if (isErr(n)) return n
      out.push(n)
    }
  }
  return out
}

const scalar = (value: Value): Scalar => (isRange(value) ? value.range[0]?.[0] ?? null : value)

type Fn = (args: Value[], raw: Node[], ev: (node: Node) => Value) => Value

const num1 = (fn: (n: number) => number): Fn => args => {
  const n = toNumber(scalar(args[0] ?? null))
  if (isErr(n)) return n
  const out = fn(n)
  return Number.isFinite(out) ? out : new SheetError('#NUM!')
}

const text1 = (fn: (s: string) => Scalar): Fn => args => {
  const s = toText(scalar(args[0] ?? null))
  return isErr(s) ? s : fn(s)
}

const roundTo = (n: number, digits: number, mode: 'round' | 'up' | 'down') => {
  const factor = 10 ** digits
  const scaled = n * factor
  const r = mode === 'round' ? Math.sign(scaled) * Math.round(Math.abs(scaled) + 1e-9) : mode === 'up' ? Math.sign(scaled) * Math.ceil(Math.abs(scaled) - 1e-9) : Math.trunc(scaled)
  return r / factor
}

const rounder = (mode: 'round' | 'up' | 'down'): Fn => args => {
  const n = toNumber(scalar(args[0] ?? null)); if (isErr(n)) return n
  const d = toNumber(scalar(args[1] ?? 0)); if (isErr(d)) return d
  return roundTo(n, Math.trunc(d), mode)
}

const conditional = (kind: 'sum' | 'count' | 'average'): Fn => args => {
  const range = args[0]
  if (!range || !isRange(range)) return new SheetError('#VALUE!')
  const test = matcher(scalar(args[1] ?? null))
  const target = kind === 'count' ? null : args[2] && isRange(args[2]) ? args[2] : range
  let total = 0, count = 0
  range.range.forEach((row, r) => row.forEach((cell, c) => {
    if (!test(cell)) return
    if (kind === 'count') { count++; return }
    const value = (target as RangeValue).range[r]?.[c]
    if (typeof value === 'number') { total += value; count++ }
  }))
  if (kind === 'count') return count
  if (kind === 'sum') return total
  return count ? total / count : new SheetError('#DIV/0!')
}

export const FUNCTIONS: Record<string, Fn> = {
  SUM: args => { const n = numbers(args); return isErr(n) ? n : n.reduce((a, b) => a + b, 0) },
  AVERAGE: args => { const n = numbers(args); return isErr(n) ? n : n.length ? n.reduce((a, b) => a + b, 0) / n.length : new SheetError('#DIV/0!') },
  MIN: args => { const n = numbers(args); return isErr(n) ? n : n.length ? Math.min(...n) : 0 },
  MAX: args => { const n = numbers(args); return isErr(n) ? n : n.length ? Math.max(...n) : 0 },
  MEDIAN: args => {
    const n = numbers(args); if (isErr(n)) return n
    if (!n.length) return new SheetError('#NUM!')
    const sorted = [...n].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2)
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  },
  PRODUCT: args => { const n = numbers(args); return isErr(n) ? n : n.reduce((a, b) => a * b, 1) },
  COUNT: args => flatten(args).filter(value => typeof value === 'number').length,
  COUNTA: args => flatten(args).filter(value => value !== null && value !== '').length,
  COUNTBLANK: args => flatten(args).filter(value => value === null || value === '').length,
  SUMIF: conditional('sum'),
  COUNTIF: conditional('count'),
  AVERAGEIF: conditional('average'),
  ROUND: rounder('round'),
  ROUNDUP: rounder('up'),
  ROUNDDOWN: rounder('down'),
  INT: num1(Math.floor),
  ABS: num1(Math.abs),
  SQRT: num1(n => (n < 0 ? Number.NaN : Math.sqrt(n))),
  POWER: args => { const a = toNumber(scalar(args[0] ?? null)), b = toNumber(scalar(args[1] ?? null)); if (isErr(a)) return a; if (isErr(b)) return b; const r = a ** b; return Number.isFinite(r) ? r : new SheetError('#NUM!') },
  MOD: args => { const a = toNumber(scalar(args[0] ?? null)), b = toNumber(scalar(args[1] ?? null)); if (isErr(a)) return a; if (isErr(b)) return b; return b === 0 ? new SheetError('#DIV/0!') : a - b * Math.floor(a / b) },
  PI: () => Math.PI,
  RAND: () => Math.random(),
  IF: (_args, raw, ev) => {
    const test = toBool(scalar(ev(raw[0] ?? { t: 'bool', v: false })))
    if (isErr(test)) return test
    const branch = test ? raw[1] : raw[2]
    return branch ? scalar(ev(branch)) : test
  },
  IFERROR: (_args, raw, ev) => { const value = scalar(ev(raw[0] ?? { t: 'str', v: '' })); return isErr(value) ? scalar(ev(raw[1] ?? { t: 'str', v: '' })) : value },
  AND: args => { for (const value of flatten(args)) { if (value === null) continue; const b = toBool(value); if (isErr(b)) return b; if (!b) return false } return true },
  OR: args => { for (const value of flatten(args)) { if (value === null) continue; const b = toBool(value); if (isErr(b)) return b; if (b) return true } return false },
  NOT: args => { const b = toBool(scalar(args[0] ?? null)); return isErr(b) ? b : !b },
  CONCAT: args => { let out = ''; for (const value of flatten(args)) { const s = toText(value); if (isErr(s)) return s; out += s } return out },
  CONCATENATE: args => FUNCTIONS.CONCAT(args, [], () => null),
  LEN: text1(s => s.length),
  UPPER: text1(s => s.toUpperCase()),
  LOWER: text1(s => s.toLowerCase()),
  TRIM: text1(s => s.trim().replace(/\s+/g, ' ')),
  LEFT: args => { const s = toText(scalar(args[0] ?? null)); const n = toNumber(scalar(args[1] ?? 1)); if (isErr(s)) return s; if (isErr(n)) return n; return s.slice(0, Math.max(0, n)) },
  RIGHT: args => { const s = toText(scalar(args[0] ?? null)); const n = toNumber(scalar(args[1] ?? 1)); if (isErr(s)) return s; if (isErr(n)) return n; return n <= 0 ? '' : s.slice(-n) },
  MID: args => { const s = toText(scalar(args[0] ?? null)); const start = toNumber(scalar(args[1] ?? 1)); const n = toNumber(scalar(args[2] ?? 0)); if (isErr(s)) return s; if (isErr(start)) return start; if (isErr(n)) return n; return s.slice(start - 1, start - 1 + n) },
  TODAY: () => Math.floor(dateToSerial(new Date())),
  NOW: () => dateToSerial(new Date()),
  DATE: args => { const [y, m, d] = args.map(arg => toNumber(scalar(arg))); for (const v of [y, m, d]) if (isErr(v)) return v; return dateToSerial(new Date(y as number, (m as number) - 1, d as number)) },
  VLOOKUP: args => {
    const key = scalar(args[0] ?? null), table = args[1], index = toNumber(scalar(args[2] ?? 1))
    const approximate = args[3] === undefined ? true : toBool(scalar(args[3]))
    if (!table || !isRange(table)) return new SheetError('#VALUE!')
    if (isErr(index)) return index
    if (isErr(approximate)) return approximate
    if (index < 1 || index > (table.range[0]?.length ?? 0)) return new SheetError('#REF!')
    let found = -1
    for (let r = 0; r < table.range.length; r++) {
      const cell = table.range[r][0]
      if (compare(cell, key) === 0 && (typeof cell === typeof key || cell === null)) { found = r; break }
      if (approximate && cell !== null && compare(cell, key) <= 0) found = r
    }
    return found === -1 ? new SheetError('#N/A') : table.range[found][index - 1]
  },
}

export const FUNCTION_NAMES = Object.keys(FUNCTIONS).sort()

/** Functions whose result reads best as a date. */
const DATE_FUNCTIONS = new Set(['TODAY', 'NOW', 'DATE'])

type Parsed = { node: Node; hint?: NumFmt } | { error: SheetError }

export class Evaluator {
  private memo = new Map<string, Scalar>()
  private visiting = new Set<string>()
  private parsed = new Map<string, Parsed>()

  private workbook: Workbook
  constructor(workbook: Workbook) { this.workbook = workbook }

  private sheetFor(name: string | undefined, fallback: Sheet) {
    if (!name) return fallback
    return this.workbook.sheets.find(sheet => sheet.name.toLowerCase() === name.toLowerCase()) ?? null
  }

  private parse(raw: string): Parsed {
    const cached = this.parsed.get(raw)
    if (cached) return cached
    let result: Parsed
    try {
      const node = parseFormula(raw.slice(1))
      result = { node, hint: node.t === 'fn' && DATE_FUNCTIONS.has(node.name) ? 'date' : undefined }
    } catch (error) {
      result = { error: isErr(error) ? error : new SheetError('#ERROR!') }
    }
    this.parsed.set(raw, result)
    return result
  }

  /** The value of one cell. */
  value(sheet: Sheet, key: string): Scalar {
    const id = `${sheet.id}!${key}`
    const cached = this.memo.get(id)
    if (cached !== undefined) return cached
    if (this.visiting.has(id)) return new SheetError('#CIRC!')
    const raw = sheet.cells[key]?.v ?? ''
    let result: Scalar
    if (raw.startsWith('=') && raw.length > 1) {
      this.visiting.add(id)
      const parsed = this.parse(raw)
      result = 'error' in parsed ? parsed.error : scalar(this.evaluate(parsed.node, sheet))
      if (result === null) result = 0
      this.visiting.delete(id)
    } else if (sheet.cells[key]?.s?.fmt === 'text') {
      result = raw === '' ? null : raw
    } else {
      result = parseLiteral(raw).value
    }
    this.memo.set(id, result)
    return result
  }

  /** A format the value suggests when the cell has none of its own. */
  hint(sheet: Sheet, key: string): NumFmt | undefined {
    const raw = sheet.cells[key]?.v ?? ''
    if (raw.startsWith('=')) { const parsed = this.parse(raw); return 'node' in parsed ? parsed.hint : undefined }
    return parseLiteral(raw).hint
  }

  private evaluate(node: Node, sheet: Sheet): Value {
    switch (node.t) {
      case 'num': case 'str': case 'bool': return node.v
      case 'err': return node.v
      case 'ref': {
        const target = this.sheetFor(node.sheet, sheet)
        if (!target) return new SheetError('#REF!')
        const value = this.value(target, addr(node.row, node.col))
        return value
      }
      case 'range': {
        const target = this.sheetFor(node.sheet, sheet)
        if (!target) return new SheetError('#REF!')
        const r2 = Math.min(node.r2, Math.max(target.rows, usedRows(target)) - 1)
        const range: Scalar[][] = []
        for (let r = node.r1; r <= r2; r++) {
          const row: Scalar[] = []
          for (let c = node.c1; c <= node.c2; c++) row.push(this.value(target, addr(r, c)))
          range.push(row)
        }
        return { range }
      }
      case 'neg': { const n = toNumber(scalar(this.evaluate(node.a, sheet))); return isErr(n) ? n : -n }
      case 'pct': { const n = toNumber(scalar(this.evaluate(node.a, sheet))); return isErr(n) ? n : n / 100 }
      case 'fn': {
        const fn = FUNCTIONS[node.name]
        if (!fn) return new SheetError('#NAME?')
        const lazy = node.name === 'IF' || node.name === 'IFERROR'
        const args = lazy ? [] : node.args.map(arg => this.evaluate(arg, sheet))
        if (!lazy && !['IFERROR', 'COUNT', 'COUNTA', 'COUNTBLANK'].includes(node.name)) {
          // A direct error argument passes straight through.
          for (const arg of args) if (isErr(arg)) return arg
        }
        return fn(args, node.args, inner => this.evaluate(inner, sheet))
      }
      case 'bin': {
        const a = scalar(this.evaluate(node.a, sheet))
        const b = scalar(this.evaluate(node.b, sheet))
        if (isErr(a)) return a
        if (isErr(b)) return b
        if (node.op === '&') { const x = toText(a), y = toText(b); if (isErr(x)) return x; if (isErr(y)) return y; return x + y }
        if (['=', '<>', '<', '>', '<=', '>='].includes(node.op)) {
          const diff = compare(typeof a === 'string' ? a : a, typeof b === 'string' ? b : b)
          switch (node.op) {
            case '=': return diff === 0
            case '<>': return diff !== 0
            case '<': return diff < 0
            case '>': return diff > 0
            case '<=': return diff <= 0
            default: return diff >= 0
          }
        }
        const x = toNumber(a), y = toNumber(b)
        if (isErr(x)) return x
        if (isErr(y)) return y
        switch (node.op) {
          case '+': return x + y
          case '-': return x - y
          case '*': return x * y
          case '/': return y === 0 ? new SheetError('#DIV/0!') : x / y
          case '^': { const r = x ** y; return Number.isFinite(r) ? r : new SheetError('#NUM!') }
        }
        return new SheetError('#ERROR!')
      }
    }
  }
}

/** One past the last row that holds anything. */
export function usedRows(sheet: Sheet) {
  let max = 0
  for (const key of Object.keys(sheet.cells)) { const p = parseAddr(key); if (p && p.row + 1 > max) max = p.row + 1 }
  return max
}

export function usedCols(sheet: Sheet) {
  let max = 0
  for (const key of Object.keys(sheet.cells)) { const p = parseAddr(key); if (p && p.col + 1 > max) max = p.col + 1 }
  return max
}

/* ── display ───────────────────────────────────────────────────────── */

export function formatGeneral(n: number) {
  if (Number.isInteger(n)) return String(n)
  const abs = Math.abs(n)
  if (abs !== 0 && (abs >= 1e15 || abs < 1e-9)) return n.toExponential(4)
  return String(Number(n.toPrecision(12)))
}

export function formatDate(serial: number, withTime = false) {
  const date = serialToDate(serial)
  const pad = (v: number) => String(v).padStart(2, '0')
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return withTime ? `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}` : day
}

/** The text a cell shows. */
export function formatValue(value: Scalar, style: CellStyle | undefined, hint?: NumFmt) {
  if (value === null) return ''
  if (isErr(value)) return value.code
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'string') return value
  const fmt = style?.fmt && style.fmt !== 'auto' ? style.fmt : hint ?? 'auto'
  const fixed = (n: number, dp: number) => n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })
  switch (fmt) {
    case 'number': return fixed(value, style?.dp ?? 2)
    case 'currency': return `${value < 0 ? '-' : ''}${style?.cur ?? '$'}${fixed(Math.abs(value), style?.dp ?? 2)}`
    case 'percent': return `${fixed(value * 100, style?.dp ?? (hint === 'percent' && !style?.fmt ? decimalsOf(value * 100) : 2))}%`
    case 'date': return formatDate(value, !Number.isInteger(value))
    default: return formatGeneral(value)
  }
}

function decimalsOf(n: number) {
  const text = formatGeneral(n)
  const dot = text.indexOf('.')
  return dot === -1 ? 0 : Math.min(4, text.length - dot - 1)
}

export const isErrorValue = isErr

/* ── rewriting references ──────────────────────────────────────────── */

const SHEET_PREFIX_PLAIN = String.raw`(?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!`
const REWRITE = new RegExp(`("(?:[^"]|"")*")|((?:${SHEET_PREFIX_PLAIN})?)(\\$?)([A-Za-z]{1,3})(\\$?)(\\d+)(?![\\w(])`, 'g')

/**
 * Rewrites every single-cell reference in a formula (range ends count as two
 * references). `map` gets the parts and returns new ones, or null for #REF!.
 */
function rewrite(formula: string, map: (ref: { sheet?: string; col: number; row: number; absCol: boolean; absRow: boolean }) => { col: number; row: number } | null) {
  if (!formula.startsWith('=')) return formula
  return '=' + formula.slice(1).replace(REWRITE, (whole, str, prefix, absCol, colText, absRow, rowText, offset: number, all: string) => {
    if (str) return whole
    // Skip function names such as LOG10( and identifiers that only look like references.
    const before = all[offset - 1]
    if (before && /[\w.]/.test(before) && !prefix) return whole
    const sheet = prefix ? (prefix.startsWith("'") ? prefix.slice(1, -2).replace(/''/g, "'") : prefix.slice(0, -1)) : undefined
    const next = map({ sheet, col: colIndex(colText), row: Number(rowText) - 1, absCol: absCol === '$', absRow: absRow === '$' })
    if (!next || next.col < 0 || next.row < 0) return '#REF!'
    return `${prefix}${absCol}${colName(next.col)}${absRow}${next.row + 1}`
  })
}

/** Moves relative references, as copying a formula down or across does. */
export function shiftFormula(formula: string, dRow: number, dCol: number) {
  return rewrite(formula, ref => ({ col: ref.absCol ? ref.col : ref.col + dCol, row: ref.absRow ? ref.row : ref.row + dRow }))
}

/**
 * Keeps references pointing at the same cells after rows or columns are
 * inserted (count > 0) or deleted (count < 0) at `index` on `sheetName`.
 */
export function adjustForStructure(formula: string, formulaSheet: string, sheetName: string, axis: 'row' | 'col', index: number, count: number) {
  return rewrite(formula, ref => {
    const target = ref.sheet ?? formulaSheet
    if (target.toLowerCase() !== sheetName.toLowerCase()) return { col: ref.col, row: ref.row }
    const at = axis === 'row' ? ref.row : ref.col
    let next = at
    if (count > 0 && at >= index) next = at + count
    if (count < 0) {
      if (at >= index && at < index - count) return null
      if (at >= index - count) next = at + count
    }
    return axis === 'row' ? { col: ref.col, row: next } : { col: next, row: ref.row }
  })
}

/** Inserts (count > 0) or deletes (count < 0) rows or columns, fixing formulas everywhere. */
export function changeStructure(workbook: Workbook, sheetId: string, axis: 'row' | 'col', index: number, count: number): Workbook {
  const sheet = workbook.sheets.find(item => item.id === sheetId)
  if (!sheet || count === 0) return workbook
  return {
    sheets: workbook.sheets.map(other => {
      const cells: Record<string, Cell> = {}
      for (const [key, cell] of Object.entries(other.cells)) {
        const fixed = cell.v.startsWith('=') ? { ...cell, v: adjustForStructure(cell.v, other.name, sheet.name, axis, index, count) } : cell
        if (other.id !== sheetId) { cells[key] = fixed; continue }
        const p = parseAddr(key)!
        const at = axis === 'row' ? p.row : p.col
        if (count < 0 && at >= index && at < index - count) continue
        const moved = at >= index ? at + count : at
        cells[axis === 'row' ? addr(moved, p.col) : addr(p.row, moved)] = fixed
      }
      if (other.id !== sheetId) return { ...other, cells }
      const colWidths: Record<number, number> = {}
      for (const [key, width] of Object.entries(other.colWidths)) {
        const c = Number(key)
        if (axis === 'col' && count < 0 && c >= index && c < index - count) continue
        colWidths[axis === 'col' && c >= index ? c + count : c] = width
      }
      return {
        ...other,
        cells,
        colWidths,
        rows: axis === 'row' ? Math.max(1, other.rows + count) : other.rows,
        cols: axis === 'col' ? Math.max(1, other.cols + count) : other.cols,
      }
    }),
  }
}

/** Renaming a sheet updates every formula that names it. */
export function renameSheet(workbook: Workbook, sheetId: string, name: string): Workbook {
  const sheet = workbook.sheets.find(item => item.id === sheetId)
  if (!sheet) return workbook
  const old = sheet.name
  const quoted = /^[A-Za-z_][\w.]*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`
  const pattern = new RegExp(`("(?:[^"]|"")*")|(?:'${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "''")}'|\\b${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})!`, 'gi')
  return {
    sheets: workbook.sheets.map(other => ({
      ...other,
      name: other.id === sheetId ? name : other.name,
      cells: Object.fromEntries(Object.entries(other.cells).map(([key, cell]) => [key, cell.v.startsWith('=') ? { ...cell, v: cell.v.replace(pattern, (whole, str) => (str ? whole : `${quoted}!`)) } : cell])),
    })),
  }
}

/* ── CSV ───────────────────────────────────────────────────────────── */

export function parseCSV(text: string, delimiter?: string): string[][] {
  const source = text.replace(/^\uFEFF/, '')
  const sep = delimiter ?? (source.split('\n', 1)[0].split('\t').length > source.split('\n', 1)[0].split(',').length ? '\t' : ',')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { field += '"'; i++ }
      else if (char === '"') quoted = false
      else field += char
      continue
    }
    if (char === '"' && field === '') quoted = true
    else if (char === sep) { row.push(field); field = '' }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += char
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows
}

export function sheetFromRows(name: string, rows: string[][]): Sheet {
  const sheet = makeSheet(name)
  rows.forEach((row, r) => row.forEach((value, c) => { if (value !== '') sheet.cells[addr(r, c)] = { v: value } }))
  sheet.rows = Math.max(100, rows.length + 20)
  sheet.cols = Math.max(26, Math.max(0, ...rows.map(row => row.length)) + 2)
  return sheet
}

/** The sheet's shown values as rows of text, trimmed to what is used. */
export function displayRows(sheet: Sheet, evaluator: Evaluator, maxRows = Number.POSITIVE_INFINITY, maxCols = Number.POSITIVE_INFINITY) {
  const rows = Math.min(usedRows(sheet), maxRows)
  const cols = Math.min(usedCols(sheet), maxCols)
  const out: string[][] = []
  for (let r = 0; r < rows; r++) {
    const row: string[] = []
    for (let c = 0; c < cols; c++) { const key = addr(r, c); row.push(formatValue(evaluator.value(sheet, key), sheet.cells[key]?.s, evaluator.hint(sheet, key))) }
    out.push(row)
  }
  return out
}

export function toCSV(sheet: Sheet, evaluator: Evaluator, delimiter = ',') {
  return displayRows(sheet, evaluator).map(row => row.map(value => (/[",\n\r\t]/.test(value) || value.includes(delimiter) ? `"${value.replace(/"/g, '""')}"` : value)).join(delimiter)).join('\r\n')
}
