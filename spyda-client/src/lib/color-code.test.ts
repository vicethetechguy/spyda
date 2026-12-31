import { describe, expect, it } from 'vitest'
import { hexToHsv, hsvToHex, isFullHex, normalizeHex } from './color-code'

describe('colour codes', () => {
  it('reads every way people write a hex code', () => {
    for (const code of ['#73e8b4', '73E8B4', ' #73E8B4 ', '#73E8B4FF']) expect(normalizeHex(code)).toBe('#73E8B4')
    expect(normalizeHex('#fa0')).toBe('#FFAA00')
    for (const code of ['', '#12', '#12345', 'blue', '#GGGGGG']) expect(normalizeHex(code)).toBeNull()
  })
  it('waits for the whole code before using it', () => {
    expect(isFullHex('#FA0')).toBe(false)
    expect(isFullHex('FFAA00')).toBe(true)
  })
  it('goes to the picker and back without changing the colour', () => {
    for (const code of ['#000000', '#FFFFFF', '#73E8B4', '#FF945E', '#10151E', '#808080']) expect(hsvToHex(hexToHsv(code))).toBe(code)
  })
})
