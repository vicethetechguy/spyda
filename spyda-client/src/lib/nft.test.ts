import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import sharp from 'sharp'
import { artDirection, collectionZip, validBatch, type Collection } from './nft'

const draft: Collection = {
  id: 'draft', name: 'Nightfall', description: 'Guardians', reference: 'private-reference',
  style: 'Sculpture', supply: 2, editions: 3, art: [],
}

describe('NFT Maker', () => {
  it('pairs each numbered edition with the correct original image and omits the private reference', async () => {
    const images = await Promise.all(['#bb4400', '#005599'].map(background =>
      sharp({ create: { width: 32, height: 32, channels: 3, background } }).webp().toBuffer()))
    const art = images.map((image, index) => ({
      ...artDirection(draft, index), image: 'data:image/webp;base64,' + image.toString('base64'),
    }))
    const blob = await collectionZip({ ...draft, art }, () => {})
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const manifest = JSON.parse(strFromU8(files['collection.json']))
    expect(Object.keys(files)).toHaveLength(9)
    expect(manifest.total).toBe(6)
    expect(JSON.stringify(manifest)).not.toContain(draft.reference)
    for (const entry of manifest.tokens) {
      const metadata = JSON.parse(strFromU8(files[entry.metadata]))
      expect(metadata.image).toBe('../' + entry.image)
      expect(entry.edition).toBe((entry.token - 1) % 3 + 1)
      expect([...files[entry.image]]).toEqual([...images[Math.floor((entry.token - 1) / 3)]])
    }
  })

  it('varies the direction for every artwork at the maximum supply', () => {
    const directions = Array.from({ length: 50 }, (_, i) => artDirection(draft, i).instruction)
    expect(new Set(directions).size).toBe(50)
  })

  it('blocks incomplete batches and invalid counts', async () => {
    for (const value of [0, -1, 1.2, NaN, Infinity]) {
      expect(validBatch(value, 1)).toBe(false)
      expect(validBatch(1, value)).toBe(false)
    }
    expect(validBatch(50, 200)).toBe(true)
    expect(validBatch(51, 1)).toBe(false)
    expect(validBatch(1, 201)).toBe(false)
    await expect(collectionZip(draft, () => {})).rejects.toThrow('Finish')
  })
})
