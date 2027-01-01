import type { CanvasPreset } from './editor-objects'

/** Everything a person can start on Spyda, for the "Create a design" window and the Templates page. */

export type FormatCategory = 'social' | 'print' | 'business' | 'ads'
export type DesignFormat = CanvasPreset & { category: FormatCategory }

export const FORMATS: DesignFormat[] = [
  { id: 'ig-post', name: 'Instagram post', detail: '4:5 · 1080 × 1350', width: 1080, height: 1350, category: 'social' },
  { id: 'story', name: 'Story or reel', detail: '9:16 · 1080 × 1920', width: 1080, height: 1920, category: 'social' },
  { id: 'square', name: 'Square post', detail: '1:1 · 1080 × 1080', width: 1080, height: 1080, category: 'social' },
  { id: 'fb-post', name: 'Facebook post', detail: '1200 × 630', width: 1200, height: 630, category: 'social' },
  { id: 'x-post', name: 'X post', detail: '16:9 · 1600 × 900', width: 1600, height: 900, category: 'social' },
  { id: 'yt-thumb', name: 'YouTube thumbnail', detail: '1280 × 720', width: 1280, height: 720, category: 'social' },
  { id: 'tiktok', name: 'TikTok cover', detail: '9:16 · 1080 × 1920', width: 1080, height: 1920, category: 'social' },
  { id: 'pin', name: 'Pinterest pin', detail: '2:3 · 1000 × 1500', width: 1000, height: 1500, category: 'social' },
  { id: 'bio', name: 'Link in bio', detail: '1080 × 1920', width: 1080, height: 1920, category: 'social' },
  { id: 'fb-cover', name: 'Facebook cover', detail: '1640 × 624', width: 1640, height: 624, category: 'social' },
  { id: 'phone-wallpaper', name: 'Phone wallpaper', detail: '1080 × 2340', width: 1080, height: 2340, category: 'social' },
  { id: 'desktop-wallpaper', name: 'Desktop wallpaper', detail: '2560 × 1440', width: 2560, height: 1440, category: 'social' },
  { id: 'a4', name: 'A4 flyer', detail: 'Portrait · 1240 × 1754', width: 1240, height: 1754, category: 'print' },
  { id: 'a5', name: 'A5 flyer', detail: 'Portrait · 874 × 1240', width: 874, height: 1240, category: 'print' },
  { id: 'letter', name: 'US Letter flyer', detail: '8.5 × 11 in · 1275 × 1650', width: 1275, height: 1650, category: 'print' },
  { id: 'poster', name: 'Poster', detail: '18 × 24 in · 1800 × 2400', width: 1800, height: 2400, category: 'print' },
  { id: 'invite', name: 'Invitation', detail: '5 × 7 in · 1500 × 2100', width: 1500, height: 2100, category: 'print' },
  { id: 'collage', name: 'Photo collage', detail: '4:3 · 2000 × 1500', width: 2000, height: 1500, category: 'print' },
  { id: 'menu', name: 'Menu', detail: 'A4 · 1240 × 1754', width: 1240, height: 1754, category: 'print' },
  { id: 'biz-card', name: 'Business card', detail: '3.5 × 2 in · 1050 × 600', width: 1050, height: 600, category: 'business' },
  { id: 'logo', name: 'Logo', detail: '1000 × 1000', width: 1000, height: 1000, category: 'business' },
  { id: 'resume', name: 'Resume', detail: 'A4 · 1240 × 1754', width: 1240, height: 1754, category: 'business' },
  { id: 'invoice', name: 'Invoice', detail: 'A4 · 1240 × 1754', width: 1240, height: 1754, category: 'business' },
  { id: 'certificate', name: 'Certificate', detail: 'A4 · 1754 × 1240', width: 1754, height: 1240, category: 'business' },
  { id: 'brochure', name: 'Brochure', detail: 'A4, folded in three · 1754 × 1240', width: 1754, height: 1240, category: 'business' },
  { id: 'web-banner', name: 'Web banner', detail: '16:9 · 1920 × 1080', width: 1920, height: 1080, category: 'ads' },
  { id: 'leaderboard', name: 'Leaderboard ad', detail: '728 × 90 @2x · 1456 × 180', width: 1456, height: 180, category: 'ads' },
  { id: 'email-header', name: 'Email header', detail: '1200 × 400', width: 1200, height: 400, category: 'ads' },
  { id: 'square-ad', name: 'Square ad', detail: '1200 × 1200', width: 1200, height: 1200, category: 'ads' },
]

export type ExploreGroup = 'social' | 'video' | 'business' | 'print'
export type ExploreItem = {
  id: string
  name: string
  width: number
  height: number
  group: ExploreGroup
  /** A canvas of this size, or the studio that makes this kind of work. */
  open: { canvas: CanvasPreset } | { path: string }
  words?: string
}

const canvas = (id: string, words = ''): ExploreItem => {
  const format = FORMATS.find(item => item.id === id)!
  return { id, name: format.name, width: format.width, height: format.height, group: format.category === 'ads' ? 'business' : format.category, open: { canvas: format }, words }
}
const studio = (id: string, name: string, width: number, height: number, group: ExploreGroup, path: string, words = ''): ExploreItem => ({ id, name, width, height, group, open: { path }, words })

/** The Templates page, best-known first. */
export const EXPLORE: ExploreItem[] = [
  canvas('ig-post', 'flyer'), canvas('biz-card'), canvas('a4', 'event party church'), canvas('story', 'instagram whatsapp status'), canvas('logo', 'brand'), canvas('poster', 'event'),
  studio('presentation', 'Presentation', 1920, 1080, 'business', '/studio', 'slides pitch deck powerpoint'), canvas('invite', 'wedding birthday'),
  studio('video', 'Mobile video', 1080, 1920, 'video', '/video?new=portrait', 'reel tiktok edit'), canvas('yt-thumb'), canvas('collage', 'photos memories'), canvas('resume', 'cv'),
  canvas('square'), canvas('menu', 'restaurant food'), studio('wide-video', 'Landscape video', 1920, 1080, 'video', '/video?new=landscape', 'youtube edit'), canvas('fb-post'),
  canvas('certificate', 'award'), studio('motion', 'Motion design', 1080, 1350, 'video', '/motion/animator', 'animate animated flyer'), canvas('pin'), canvas('brochure', 'leaflet'),
  canvas('tiktok', 'video shorts'), studio('ebook', 'Ebook', 1240, 1754, 'business', '/studio', 'book pages guide'), canvas('invoice', 'receipt bill'), canvas('web-banner', 'website'),
  canvas('bio', 'linktree'), canvas('phone-wallpaper'), canvas('x-post', 'twitter'), canvas('desktop-wallpaper'), canvas('email-header', 'newsletter'), canvas('fb-cover'),
]

/** The tiles for a group and what was typed, every word matched. */
export function exploreMatches(query: string, group: ExploreGroup | null, items = EXPLORE) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  return items.filter(item => {
    const text = `${item.name} ${item.group} ${item.words ?? ''}`.toLowerCase()
    return (!group || item.group === group) && words.every(word => text.includes(word))
  })
}
