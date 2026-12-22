import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { isZip, picturesInZip } from './element-zip'

const zip = (files: Record<string, Uint8Array>) => new File([zipSync(files) as Uint8Array<ArrayBuffer>], 'pack.zip')

describe('Elements from a zip', () => {
  it('finds pictures in every folder, in order, and skips the rest', async () => {
    const big = new Uint8Array(500_000).map((_, index) => (index * 7919) % 251)
    const { pictures, other } = await picturesInZip(zip({
      'pack/star 10.png': big,
      'pack/star 2.PNG': strToU8('two'),
      'pack/logos/mark.svg': strToU8('<svg/>'),
      'pack/source.ai': strToU8('ai'),
      'read me.txt': strToU8('hi'),
      '__MACOSX/pack/._star 2.PNG': strToU8('junk'),
      'pack/.DS_Store': strToU8('junk'),
    }))
    expect(pictures.map(file => [file.name, file.type])).toEqual([
      ['mark.svg', 'image/svg+xml'], ['star 2.PNG', 'image/png'], ['star 10.png', 'image/png'],
    ])
    // Every byte, compared in one go: toEqual on half a million numbers takes seconds.
    const unpacked = new Uint8Array(await pictures[2].arrayBuffer())
    expect(unpacked.length === big.length && unpacked.every((byte, index) => byte === big[index])).toBe(true)
    expect(other).toBe(2)
  })

  it('stops at 300 pictures and says how many were left', async () => {
    const files = Object.fromEntries(Array.from({ length: 305 }, (_, index) => [`${index}.png`, strToU8('x')]))
    const { pictures, tooBig } = await picturesInZip(zip(files))
    expect([pictures.length, tooBig]).toEqual([300, 5])
  })

  it('explains a zip it cannot open', async () => {
    await expect(picturesInZip(new File(['not a zip'], 'broken.zip'))).rejects.toThrow('broken.zip could not be opened')
  })

  it('knows a zip by its name when the browser gives no type', () => {
    expect(isZip(new File([], 'Pack.ZIP'))).toBe(true)
    expect(isZip(new File([], 'zip.png', { type: 'image/png' }))).toBe(false)
  })
})
