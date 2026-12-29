import sharp from 'sharp'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { oembedAddress, picturesOnPage, postAddress, readyPicture } = await import('../../api/grab.js')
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

describe('short links from phone apps', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('finds the pin behind pin.it, without who sent it', async () => {
    const hops: Record<string, string> = {
      'https://pin.it/abc': 'https://1.1.1.1/url_shortener/abc/redirect/',
      'https://1.1.1.1/url_shortener/abc/redirect/': 'https://www.pinterest.com/pin/123456/sent/?invite_code=zz&sender=9',
    }
    vi.stubGlobal('fetch', vi.fn(async (url: URL) => new Response(null, { status: 302, headers: { location: hops[url.href] } })))
    expect((await postAddress(new URL('https://pin.it/abc'))).href).toBe('https://www.pinterest.com/pin/123456/')
  })
  it('refuses to be led to a private address', async () => {
    const fetched = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } }))
    vi.stubGlobal('fetch', fetched)
    expect((await postAddress(new URL('https://pin.it/abc'))).href).toBe('https://pin.it/abc')
    expect(fetched).toHaveBeenCalledTimes(1)
  })
  it('tidies long pin links and leaves others alone', async () => {
    expect((await postAddress(new URL('https://uk.pinterest.com/pin/some-title--42/?x=1'))).href).toBe('https://www.pinterest.com/pin/42/')
    expect((await postAddress(new URL('https://dribbble.com/shots/1'))).href).toBe('https://dribbble.com/shots/1')
  })
})
