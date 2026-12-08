import { describe, expect, it } from 'vitest'
import {
  Evaluator, SheetError, adjustForStructure, changeStructure, colIndex, colName, formatValue, makeSheet, parseCSV, parseLiteral, renameSheet, shiftFormula, toCSV, type Sheet, type Workbook,
} from './sheet-engine'

function book(cells: Record<string, string>, extra: Sheet[] = []): { wb: Workbook; sheet: Sheet; ev: Evaluator } {
  const sheet = makeSheet('Sheet1', 's1')
  for (const [key, v] of Object.entries(cells)) sheet.cells[key] = { v }
  const wb = { sheets: [sheet, ...extra] }
  return { wb, sheet, ev: new Evaluator(wb) }
}

const val = (cells: Record<string, string>, key: string, extra: Sheet[] = []) => { const { sheet, ev } = book(cells, extra); return ev.value(sheet, key) }

describe('addresses', () => {
  it('names columns past Z', () => {
    expect(colName(0)).toBe('A')
    expect(colName(25)).toBe('Z')
    expect(colName(26)).toBe('AA')
    expect(colName(701)).toBe('ZZ')
    expect(colIndex('AA')).toBe(26)
    expect(colIndex('ZZ')).toBe(701)
  })
})

describe('literals', () => {
  it('reads numbers, percents, money, booleans and dates', () => {
    expect(parseLiteral('1,200.5').value).toBe(1200.5)
    expect(parseLiteral('15%')).toEqual({ value: 0.15, hint: 'percent' })
    expect(parseLiteral('₦500')).toEqual({ value: 500, hint: 'currency' })
    expect(parseLiteral('TRUE').value).toBe(true)
    expect(parseLiteral('2024-01-01')).toEqual({ value: 45292, hint: 'date' })
    expect(parseLiteral('hello').value).toBe('hello')
  })
})

describe('formulas', () => {
  it('does arithmetic with precedence', () => {
    expect(val({ A1: '=1+2*3' }, 'A1')).toBe(7)
    expect(val({ A1: '=(1+2)*3' }, 'A1')).toBe(9)
    expect(val({ A1: '=2^3^2' }, 'A1')).toBe(512)
    expect(val({ A1: '=-2^2' }, 'A1')).toBe(4)
    expect(val({ A1: '=50%' }, 'A1')).toBe(0.5)
    expect(val({ A1: '="a"&"b"&1' }, 'A1')).toBe('ab1')
  })

  it('follows references and ranges', () => {
    const cells = { A1: '1', A2: '2', A3: '3', A4: 'text', B1: '=SUM(A1:A4)', B2: '=AVERAGE(A1:A3)', B3: '=A1+A2*B1', B4: '=COUNT(A:A)', B5: '=COUNTA(A1:A4)' }
    expect(val(cells, 'B1')).toBe(6)
    expect(val(cells, 'B2')).toBe(2)
    expect(val(cells, 'B3')).toBe(13)
    expect(val(cells, 'B4')).toBe(3)
    expect(val(cells, 'B5')).toBe(4)
  })

  it('reads other sheets', () => {
    const other = makeSheet('Sales Q1', 's2')
    other.cells.A1 = { v: '40' }
    expect(val({ A1: "='Sales Q1'!A1*2" }, 'A1', [other])).toBe(80)
    const plain = makeSheet('Data', 's3')
    plain.cells.B2 = { v: '5' }
    expect(val({ A1: '=Data!B2+1' }, 'A1', [plain])).toBe(6)
  })

  it('reports errors', () => {
    expect(val({ A1: '=1/0' }, 'A1')).toEqual(new SheetError('#DIV/0!'))
    expect(val({ A1: '=NOPE(1)' }, 'A1')).toEqual(new SheetError('#NAME?'))
    expect(val({ A1: '="a"+1' }, 'A1')).toEqual(new SheetError('#VALUE!'))
    expect(val({ A1: '=A2', A2: '=A1' }, 'A1')).toEqual(new SheetError('#CIRC!'))
    expect(val({ A1: '=1+' }, 'A1')).toEqual(new SheetError('#ERROR!'))
    expect(val({ A1: '=IFERROR(1/0,"none")' }, 'A1')).toBe('none')
  })

  it('runs logic, text and lookup functions', () => {
    expect(val({ A1: '5', B1: '=IF(A1>3,"big","small")' }, 'B1')).toBe('big')
    expect(val({ A1: '=AND(TRUE,1>0)' }, 'A1')).toBe(true)
    expect(val({ A1: '=UPPER(LEFT("spyda",3))' }, 'A1')).toBe('SPY')
    expect(val({ A1: '=ROUND(2.345,2)' }, 'A1')).toBe(2.35)
    expect(val({ A1: '=MOD(-3,2)' }, 'A1')).toBe(1)
    const table = { A1: 'apple', B1: '3', A2: 'pear', B2: '7', A3: 'plum', B3: '1' }
    expect(val({ ...table, D1: '=VLOOKUP("pear",A1:B3,2,FALSE)' }, 'D1')).toBe(7)
    expect(val({ ...table, D1: '=VLOOKUP("kiwi",A1:B3,2,FALSE)' }, 'D1')).toEqual(new SheetError('#N/A'))
    expect(val({ ...table, D1: '=SUMIF(B1:B3,">2")' }, 'D1')).toBe(10)
    expect(val({ ...table, D1: '=COUNTIF(A1:A3,"p*")' }, 'D1')).toBe(2)
    expect(val({ ...table, D1: '=SUMIF(A1:A3,"plum",B1:B3)' }, 'D1')).toBe(1)
  })
})

describe('formatting', () => {
  it('shows numbers in their formats', () => {
    expect(formatValue(1234.5, { fmt: 'currency' })).toBe('$1,234.50')
    expect(formatValue(-3, { fmt: 'currency', cur: '₦', dp: 0 })).toBe('-₦3')
    expect(formatValue(0.125, { fmt: 'percent', dp: 1 })).toBe('12.5%')
    expect(formatValue(0.15, undefined, 'percent')).toBe('15%')
    expect(formatValue(45292, { fmt: 'date' })).toBe('2024-01-01')
    expect(formatValue(0.1 + 0.2, undefined)).toBe('0.3')
  })
})

describe('rewriting references', () => {
  it('shifts relative references and keeps absolute ones', () => {
    expect(shiftFormula('=A1+$B$1+B$2+$C3', 1, 1)).toBe('=B2+$B$1+C$2+$C4')
    expect(shiftFormula('=SUM(A1:A3)&"A1"', 2, 0)).toBe('=SUM(A3:A5)&"A1"')
    expect(shiftFormula('=A1', -1, 0)).toBe('=#REF!')
    expect(shiftFormula('=LOG10(A1)', 1, 0)).toBe('=LOG10(A2)')
  })

  it('follows inserted and deleted rows', () => {
    expect(adjustForStructure('=A1+A5', 'Sheet1', 'Sheet1', 'row', 2, 3)).toBe('=A1+A8')
    expect(adjustForStructure('=A3', 'Sheet1', 'Sheet1', 'row', 2, -1)).toBe('=#REF!')
    expect(adjustForStructure('=Other!A5', 'Sheet1', 'Sheet1', 'row', 0, 1)).toBe('=Other!A5')
  })

  it('moves cells when a row is inserted', () => {
    const { wb } = book({ A1: '1', A2: '2', A3: '=A1+A2' })
    const next = changeStructure(wb, 's1', 'row', 1, 1)
    const sheet = next.sheets[0]
    expect(sheet.cells.A3?.v).toBe('2')
    expect(sheet.cells.A4?.v).toBe('=A1+A3')
    expect(new Evaluator(next).value(sheet, 'A4')).toBe(3)
  })

  it('renames sheets inside formulas', () => {
    const other = makeSheet('Data', 's2')
    const { wb } = book({ A1: '=Data!A1+1' }, [other])
    const next = renameSheet(wb, 's2', 'My data')
    expect(next.sheets[0].cells.A1.v).toBe("='My data'!A1+1")
  })
})

describe('CSV', () => {
  it('parses quotes, commas and new lines', () => {
    expect(parseCSV('a,"b, c",d\n1,"say ""hi""","x\ny"')).toEqual([['a', 'b, c', 'd'], ['1', 'say "hi"', 'x\ny']])
    expect(parseCSV('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']])
  })

  it('writes shown values', () => {
    const { sheet, ev } = book({ A1: 'name', B1: 'total', A2: 'a, b', B2: '=2*3' })
    expect(toCSV(sheet, ev)).toBe('name,total\r\n"a, b",6')
  })
})
