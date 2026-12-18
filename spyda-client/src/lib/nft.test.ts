import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import sharp from 'sharp'
import { artDirection, collectionZip, traitValue, traitsFor, validBatch, type Collection } from './nft'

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

  it('gives every piece its own pose and look while keeping the character', () => {
    const looks = Array.from({ length: 50 }, (_, i) => traitsFor(i))
    const key = (i: number) => traitValue(looks[i], 'Pose') + '|' + traitValue(looks[i], 'Expression')
    expect(new Set(looks.map((_, i) => key(i))).size).toBe(50)
    for (let i = 1; i < 50; i++) {
      expect(traitValue(looks[i], 'Pose')).not.toBe(traitValue(looks[i - 1], 'Pose'))
      expect(traitValue(looks[i], 'Outfit')).not.toBe(traitValue(looks[i - 1], 'Outfit'))
    }
    const brief = artDirection(draft, 3).instruction
    expect(brief).toMatch(/Do NOT copy the reference pose/)
    expect(brief).not.toMatch(/Preserve the defining subject identity, pose/)
    expect(brief).toContain(traitValue(looks[3], 'Pose')!)
    const rarities = new Set(looks.map(look => traitValue(look, 'Rarity')))
    expect([...rarities].sort()).toEqual(['Common', 'Epic', 'Legendary', 'Rare'])
  })

  it('writes the traits into each token\'s metadata', async () => {
    const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#123456' } }).webp().toBuffer()
    const one = { ...draft, supply: 1, editions: 1, art: [{ ...artDirection(draft, 0), image: 'data:image/webp;base64,' + image.toString('base64') }] }
    const files = unzipSync(new Uint8Array(await (await collectionZip(one, () => {})).arrayBuffer()))
    const metadata = JSON.parse(strFromU8(files['metadata/0001.json']))
    const types = metadata.attributes.map((a: { trait_type: string }) => a.trait_type)
    expect(types).toEqual(expect.arrayContaining(['Pose', 'Expression', 'Outfit', 'Headwear', 'Accessory', 'Shot', 'Rarity']))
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
