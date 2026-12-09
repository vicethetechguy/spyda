import { describe, expect, it } from 'vitest'
import { FALLBACK_FAMILY, lookAlikeFor, resolveFamily } from './fonts'

describe('Fonts a design names', () => {
  it('keeps a family that loaded', () => {
    expect(resolveFamily('Oswald', new Set())).toBe('Oswald')
  })

  it('stands a commercial font in with its closest free look-alike', () => {
    expect(lookAlikeFor('Gotham')).toBe('Montserrat')
    expect(lookAlikeFor('helvetica neue')).toBe('Inter')
    expect(lookAlikeFor('Futura Bold')).toBe('Jost')
    expect(resolveFamily('Futura', new Set(['Futura']))).toBe('Jost')
  })

  it('falls back to the bundled family only when there is nothing closer', () => {
    expect(resolveFamily('Totally Made Up', new Set(['Totally Made Up']))).toBe(FALLBACK_FAMILY)
    expect(resolveFamily('Futura', new Set(['Futura', 'Jost']))).toBe(FALLBACK_FAMILY)
    expect(resolveFamily(null, new Set())).toBe(FALLBACK_FAMILY)
  })
})
