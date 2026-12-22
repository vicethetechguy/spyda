import { afterEach, expect, it, vi } from 'vitest'
import { deleteAsset } from '../asset-store'
import { blankVideoProject, deleteVideoProject, readVideoProject, saveVideoProject } from './video-projects'

vi.mock('../asset-store', () => ({ deleteAsset: vi.fn(async () => undefined) }))
afterEach(() => vi.unstubAllGlobals())

it('preserves the shared footage until the last project is removed', async () => {
  const storage = new Map<string,string>()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key,value)
    },
    dispatchEvent: vi.fn()
  })
  const original = blankVideoProject('Original')
  const draft = blankVideoProject('Director')
  original.media = [{ id: 'source', kind: 'video', name: 'Intro', duration: 8, width: 720, height: 1280, thumbnail: null }]
  draft.media = [...original.media, { ...original.media[0], id: 'score', kind: 'audio' }]
  expect(saveVideoProject(original)).toBe(true)
  expect(saveVideoProject(draft)).toBe(true)
  await deleteVideoProject(original.id)
  expect(deleteAsset).not.toHaveBeenCalled()
  expect(readVideoProject(draft.id)?.media).toHaveLength(2)
  await deleteVideoProject(draft.id)
  expect(deleteAsset).toHaveBeenCalledWith('vmedia-source')
  expect(deleteAsset).toHaveBeenCalledWith('vmedia-score')
})
