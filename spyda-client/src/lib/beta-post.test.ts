import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { X_LIMIT, postLinkProblem, postText, xLength, xPostUrl } from './beta-post'

describe('the post a tester shares on X', () => {
  it('fits a free X account for every track', () => {
    for (const track of ['graphics', 'motion', 'video'] as const) {
      const text = postText(track, 'https://spydadesign.xyz/beta?ref=AB12CD34')
      expect(xLength(text)).toBeLessThanOrEqual(X_LIMIT)
      // Even if X counted the link and every byte in full.
      expect(text.length).toBeLessThanOrEqual(X_LIMIT)
    }
  })
  it('names what they chose', () => {
    expect(postText('motion', 'x')).toContain('I just joined Spyda to test out Motion Design')
    expect(postText('video', 'x')).toContain('Video Editing')
  })
  it('counts like X does', () => {
    expect(xLength('abc https://spydadesign.xyz/a/very/long/address/that/goes/on/and/on')).toBe(27)
    expect(xLength('💚a')).toBe(3)
  })
  it('keeps the whole text in the link to X', () => {
    const text = postText('graphics', 'https://spydadesign.xyz/beta?ref=AB12CD34')
    expect(new URL(xPostUrl(text)).searchParams.get('text')).toBe(text)
  })
  it('accepts only a post from the handle they joined with', () => {
    for (const good of ['https://x.com/Ada/status/1234567890?s=20', 'twitter.com/ada/status/1234567890', 'https://x.com/i/status/1234567890', ' https://x.com/i/web/status/1234567890 ']) expect(postLinkProblem(good, 'ada')).toBeNull()
    for (const bad of ['', 'https://x.com/ada', 'https://x.com.evil.co/ada/status/1234567890']) expect(postLinkProblem(bad, 'ada')).toMatch(/not a link/)
    expect(postLinkProblem('https://x.com/tobi/status/1234567890', 'ada')).toMatch(/from @tobi/)
  })
  it('shows the flyer when the beta link is shared', () => {
    const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string }[] }
    expect(config.rewrites[0]).toEqual({ source: '/beta', destination: '/beta.html' })
    expect(readFileSync('public/assets/spyda-beta-share.jpg').length).toBeGreaterThan(1000)
  })
})
