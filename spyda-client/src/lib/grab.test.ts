import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DESIGN_SITES, commonsPictures, linkIn, siteAddress } from './grab'

describe('the Browser beside Elements', () => {
  it('tells links from words', () => {
    expect(linkIn('Look at this pin! https://pin.it/4abC. So good')).toBe('https://pin.it/4abC')
    expect(linkIn('dribbble.com/shots/1')).toBe('https://dribbble.com/shots/1')
    expect(linkIn('birthday flyer')).toBeNull()
    expect(linkIn('flyer')).toBeNull()
  })
  it('searches a site for the words typed', () => {
    const pinterest = DESIGN_SITES[0]
    expect(siteAddress(pinterest, ' church flyer & more ')).toBe('https://www.pinterest.com/search/pins/?q=church%20flyer%20%26%20more')
    expect(siteAddress(pinterest, '')).toBe(pinterest.home)
  })
  it('lists only https sites, once each', () => {
    expect(DESIGN_SITES.every(site => site.home.startsWith('https://') && (!site.search || (site.search.startsWith('https://') && site.search.includes('%s'))))).toBe(true)
    expect(DESIGN_SITES.filter(site => !existsSync(`public/assets/sites/${site.logo}`))).toEqual([])
    expect(new Set(DESIGN_SITES.map(site => site.name)).size).toBe(DESIGN_SITES.length)
  })
  it('keeps the credit of a free picture', () => {
    expect(commonsPictures([{ index: 1, title: 'File:Lagos.jpg', imageinfo: [{ url: 'u', thumburl: 't', mime: 'image/jpeg', width: 9, extmetadata: { Artist: { value: '<a href="x">Ade</a>' }, LicenseShortName: { value: 'CC BY 4.0' } } }] }, { index: 0, title: 'File:x.svg', imageinfo: [{ url: 'u', mime: 'image/svg+xml', width: 9 }] }]))
      .toEqual([{ url: 't', thumb: 't', name: 'Lagos', credit: 'Ade · CC BY 4.0' }])
  })
})
