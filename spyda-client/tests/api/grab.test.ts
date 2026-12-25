import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

const { oembedAddress, picturesOnPage, readyPicture } = await import('../../api/grab.js')
const base = new URL('https://shots.example/shot/12')

describe('pictures on a page', () => {
  it('puts the cover first, takes the biggest version, and leaves out icons and avatars', () => {
    const pictures = picturesOnPage(`
      <title>Poster</title><meta property="og:image" content="/cover.png?x=1&amp;y=2">
      <img src="/cover.png" alt="again"><img class="avatar" src="/me.jpg"><img src="/dot.gif" width="1">
      <img src="data:image/png;base64,xx"><img src="javascript:alert(1)"><img src="/a.svg">
      <img src="/s.jpg" srcset="/s.jpg 400w, https://cdn.example/l.jpg 1600w" alt=" Big   one ">`, base)
    expect(pictures).toEqual([
      { url: 'https://shots.example/cover.png?x=1&y=2', name: 'Poster' },
      { url: 'https://cdn.example/l.jpg', name: 'Big one' },
    ])
  })
})

describe('one picture', () => {
  it('passes real pictures and refuses anything else', async () => {
    const png = await sharp({ create: { width: 20, height: 20, channels: 4, background: '#0f0' } }).png().toBuffer()
    expect((await readyPicture(png)).type).toBe('image/png')
    await expect(readyPicture(new TextEncoder().encode('<html>hello</html>'))).rejects.toThrow(/not a picture/)
    await expect(readyPicture(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="5" height="5"/>'))).rejects.toThrow(/not a picture/)
  })
})

describe('official addresses', () => {
  it('uses them for pins and videos only', () => {
    expect(oembedAddress('https://www.pinterest.com/pin/12/')).toBe('https://www.pinterest.com/oembed.json?url=https%3A%2F%2Fwww.pinterest.com%2Fpin%2F12%2F')
    expect(oembedAddress('https://youtu.be/abc')).toContain('youtube.com/oembed')
    expect(oembedAddress('https://evil.example/pinterest.com/pin/12')).toBeNull()
  })
})
