import { describe, expect, it } from 'vitest'
import { SONG_GROUPS, findSongs, loadSongs, musicCredits, songCredit, songPlacement, songUrl } from './songs'

describe('the music library', () => {
  it('has well over a thousand different songs, and every group has some', async () => {
    const songs = await loadSongs()
    expect(songs.length).toBeGreaterThan(1300)
    expect(new Set(songs.map(song => song.file)).size).toBe(songs.length)
    expect(songs.every(song => song.title && song.file.endsWith('.mp3') && !song.file.includes('/') && song.seconds > 0)).toBe(true)
    for (const group of SONG_GROUPS) expect(findSongs(songs, group.id, '').length, group.name).toBeGreaterThan(10)
  })
  it('finds by title, mood and instrument together', async () => {
    const songs = await loadSongs()
    expect(findSongs(songs, 'all', 'sneaky snitch')[0].title).toBe('Sneaky Snitch')
    expect(findSongs(songs, 'calm', 'piano').every(song => /piano/i.test(song.instruments + song.title))).toBe(true)
    expect(songUrl({ file: "Joey's Waltz #1.mp3" })).toBe("/music-files/Joey's%20Waltz%20%231.mp3")
  })
  it('lays the first song under the whole video and the next at the playhead', () => {
    expect(songPlacement(120, 20, 5, false)).toEqual({ start: 0, out: 20, fadeOut: 1.5 })
    expect(songPlacement(10, 20, 5, true)).toEqual({ start: 5, out: 10, fadeOut: 0 })
    expect(songPlacement(90, 0, 0, false)).toEqual({ start: 0, out: 90, fadeOut: 0 })
  })
  it('credits only the songs in the edit, once each', () => {
    const media = [{ id: 'a', credit: songCredit('Carefree') }, { id: 'b', credit: songCredit('Cipher') }, { id: 'c' }]
    expect(musicCredits([{ mediaId: 'a' }, { mediaId: 'a' }, { mediaId: 'c' }], media)).toEqual([songCredit('Carefree')])
  })
})
