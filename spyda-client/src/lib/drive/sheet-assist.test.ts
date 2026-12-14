import { describe, expect, it } from 'vitest'
import { makeWorkbook } from './sheet-engine'
import { applySheetOperations, describeWorkbook, parseRange } from './sheet-assist'

describe('sheet assist', () => {
  it('describes filled cells and styles', () => {
    const book = makeWorkbook()
    book.sheets[0].cells.A1 = { v: 'Name', s: { b: true } }
    const described = describeWorkbook(book, 0, 'A1')
    expect(described.activeSheet).toBe(book.sheets[0].id)
    expect(described.sheets[0]).toMatchObject({ cells: { A1: 'Name' }, styles: { A1: { b: true } } })
  })

  it('writes cells, styles, widths and frozen rows as one new workbook', () => {
    const book = makeWorkbook()
    const id = book.sheets[0].id
    const result = applySheetOperations(book, 0, [
      { op: 'set', sheet: id, cells: { A1: 'Item', B1: 'Cost', A2: 'Rent', B2: 1200, B3: '=SUM(B2:B2)', ZZZ9999999: 'no' } },
      { op: 'style', range: 'A1:B1', style: { b: true, fill: '#112233', align: 'sideways' } },
      { op: 'style', sheet: id, range: 'B2:B3', style: { fmt: 'currency', cur: '$', dp: 2 } },
      { op: 'width', sheet: id, col: 'A', width: 9999 },
      { op: 'freeze', sheet: id, rows: 1 },
    ])
    expect(result.applied).toBe(5)
    expect(book.sheets[0].cells).toEqual({})
    const sheet = result.book.sheets[0]
    expect(sheet.cells.B2).toEqual({ v: '1200', s: { fmt: 'currency', cur: '$', dp: 2 } })
    expect(sheet.cells.A1).toEqual({ v: 'Item', s: { b: true, fill: '#112233' } })
    expect(sheet.cells.B3.v).toBe('=SUM(B2:B2)')
    expect(sheet.colWidths[0]).toBe(600)
    expect(sheet.frozenRows).toBe(1)
  })

  it('adds sheets that later operations can use by ref, and skips the rest', () => {
    const book = makeWorkbook()
    const result = applySheetOperations(book, 0, [
      { op: 'addSheet', ref: 'new-1', name: book.sheets[0].name },
      { op: 'set', sheet: 'new-1', cells: { C40: 'x' } },
      { op: 'set', sheet: 'missing', cells: { A1: 'x' } },
      { op: 'style', range: 'nonsense', style: { b: true } },
      { op: 'explode' },
    ])
    expect(result.applied).toBe(2)
    expect(result.skipped).toBe(3)
    const added = result.book.sheets[1]
    expect(added.name).toBe(`${book.sheets[0].name} 2`)
    expect(added.cells.C40.v).toBe('x')
    expect(added.rows).toBeGreaterThanOrEqual(40)
    expect(result.firstAdded).toBe(1)
  })

  it('reads ranges, including whole columns', () => {
    const sheet = makeWorkbook().sheets[0]
    expect(parseRange('B3:A1', sheet)).toEqual({ r0: 0, c0: 0, r1: 2, c1: 1 })
    expect(parseRange('C', sheet)).toEqual({ r0: 0, c0: 2, r1: sheet.rows - 1, c1: 2 })
  })
})
