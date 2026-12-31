import { existsSync, statSync } from 'node:fs'
import { expect, it } from 'vitest'
import { styles } from '../../lib/nft'

it('every art style has its moving preview and its still, small enough for a phone', () => {
  for (const style of Object.keys(styles)) {
    const file = 'public/nft-styles/' + style.toLowerCase().replaceAll(' ', '-')
    const moving = file + (style === 'Pixel art' ? '.webp' : '.avif')
    for (const path of [moving, file + '-still.webp']) {
      expect(existsSync(path), path).toBe(true)
      expect(statSync(path).size, path).toBeLessThan(500 * 1024)
    }
  }
})
