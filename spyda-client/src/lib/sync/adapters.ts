import { deleteAsset, getLocalAsset, listAssetIds } from '../asset-store'
import { deleteProject, projectsReadable, projectsSaved, readProject, readProjects, saveProject, type StoredProject } from '../project-store'
import { dropDriveFile, driveItemKey, putSyncedItem, readDrive, readDriveContent, readLocalFile, removeSyncedItem, syncStudio, type DriveContent, type DriveItem } from '../drive/store'
import { deleteDoc, docSaved, putSyncedDoc, readDoc, readDocs, studioReadable } from '../studio/store'
import { newStudioId, type StudioDoc } from '../studio/model'
import { currentVideoProjectId, deleteVideoProject, listVideoProjects, newVideoProjectId, readVideoProject, saveVideoProject, type SavedVideoProject } from '../video/video-projects'
import { newId } from '../chat'
import { quietly } from './deletions'
import type { Adapter } from './engine'

/** How each kind of project is read from and put into this device's stores. */

const ASSET = /asset:([\w.-]+)/g
const assetsIn = (value: unknown) => [...new Set([...JSON.stringify(value).matchAll(ASSET)].map(match => match[1]))]
const onPage = (page: string, id: string) => {
  try { return decodeURIComponent(window.location.pathname) === `/${page}/${id}` } catch { return false }
}
const OTHER = ' (other device)'
const now = () => new Date().toISOString()
const assetFiles = { file: async (name: string) => (await getLocalAsset(name)) ?? null, dropFile: (name: string) => deleteAsset(name) }

const flyers: Adapter<StoredProject> = {
  kind: 'flyer',
  ...assetFiles,
  list: () => (projectsReadable() ? readProjects() : []).map(item => ({
    id: item.id,
    version: [item.updatedAt, item.name, item.favorite, item.template, item.pageGroup, item.pageNumber].join('|'),
    modifiedAt: item.updatedAt || item.createdAt || now(),
  })),
  read: async id => readProject(id),
  write: async (_id, data) => saveProject(data),
  remove: async id => { quietly(() => deleteProject(id)); await projectsSaved() },
  // On its own, not as an extra page of the design it differs from.
  copy: ({ pageGroup: _group, pageNumber: _page, ...data }) => saveProject({ ...data, id: newId('spyda'), name: `${data.name}${OTHER}`, updatedAt: now() } as StoredProject),
  // The preview is redrawn whenever a design is opened, and is not a change.
  essence: ({ updatedAt: _at, pagePreview: _preview, magicLayers: _layers, ...rest }) => rest,
  files: assetsIn,
  isOpen: id => {
    const match = /^\/editor\/(.+)$/.exec(window.location.pathname)
    const open = match && readProject(decodeURIComponent(match[1]))
    // The other pages of an open design are open with it.
    return Boolean(open && (open.id === id || (open.pageGroup && open.pageGroup === readProject(id)?.pageGroup)))
  },
}

const studio: Adapter<StudioDoc> = {
  kind: 'studio',
  ...assetFiles,
  list: () => (studioReadable() ? readDocs() : []).map(doc => ({ id: doc.id, version: doc.updatedAt, modifiedAt: doc.updatedAt })),
  read: async id => readDoc(id),
  write: async (_id, data) => putSyncedDoc(data),
  remove: async id => { await docSaved(id).catch(() => undefined); quietly(() => deleteDoc(id)) },
  copy: data => putSyncedDoc({ ...data, id: newStudioId('doc'), title: `${data.title}${OTHER}`, updatedAt: now() }),
  essence: ({ updatedAt: _at, ...rest }) => rest,
  files: assetsIn,
  isOpen: id => onPage('studio', id),
}

type DriveData = { item: DriveItem; content: DriveContent }
const drive: Adapter<DriveData> = {
  kind: 'drive',
  // Ebooks and decks that came or went get or lose their entry first.
  prepare: syncStudio,
  list: () => readDrive().map(item => ({
    id: driveItemKey(item),
    // A linked ebook or deck carries its own name and dates; only its place in Drive counts here.
    version: item.studioId ? [item.parentId, item.starred, item.trashedAt].join('|') : [item.updatedAt, item.name, item.parentId, item.starred, item.trashedAt].join('|'),
    modifiedAt: [item.updatedAt, item.trashedAt ?? ''].sort().pop()!,
  })),
  read: async id => {
    const item = readDrive().find(entry => driveItemKey(entry) === id)
    if (!item) return null
    return { item: { ...item, openedAt: null }, content: await readDriveContent(item) }
  },
  write: (_id, data) => putSyncedItem(data.item, data.content),
  remove: id => removeSyncedItem(id),
  copy: async ({ item, content }) => { await putSyncedItem({ ...item, id: newStudioId(item.kind), name: `${item.name}${OTHER}`, updatedAt: now() }, content) },
  essence: ({ item, content }) => ({ kind: item.kind, parentId: item.parentId, starred: item.starred, trashedAt: item.trashedAt, ...(item.studioId ? {} : { name: item.name, content }) }),
  // Moving or starring a file on two devices is not worth a second copy of it.
  work: ({ item, content }) => (item.kind === 'doc' || item.kind === 'sheet' ? { content } : null),
  files: ({ item }) => (item.kind === 'file' ? [`drive-${item.id}`] : []),
  file: name => readLocalFile(name.slice('drive-'.length)),
  dropFile: name => dropDriveFile(name.slice('drive-'.length)),
  isOpen: id => onPage('docs', id) || onPage('sheets', id),
}

let localMedia = new Set<string>()
/** Which media files are on this device, so cut-out masks a project mentions travel with it. */
async function noteLocalMedia() {
  localMedia = new Set((await listAssetIds()).filter(id => String(id).startsWith('vmedia-')))
}
const video: Adapter<SavedVideoProject> = {
  kind: 'video',
  ...assetFiles,
  prepare: noteLocalMedia,
  // The empty project the video page opens with is not worth sending.
  list: () => listVideoProjects().filter(item => item.media.length || item.project?.clips?.length || item.project?.titles?.length || item.project?.audio?.length)
    .map(item => ({ id: item.id, version: item.updatedAt, modifiedAt: item.updatedAt })),
  read: async id => {
    const saved = readVideoProject(id)
    if (!saved) return null
    // A file that could not be loaded drops out of the list while its clips stay. That gap must not reach the account.
    const known = new Set(saved.media.map(item => item.id))
    const gap = saved.project.clips.some(clip => clip.mediaId && !known.has(clip.mediaId))
    return gap ? null : saved
  },
  write: async (_id, data) => { if (!saveVideoProject(data)) throw new Error('This browser has no room for the video project.') },
  remove: id => quietly(() => deleteVideoProject(id)),
  copy: data => { saveVideoProject({ ...data, id: newVideoProjectId(), name: `${data.name}${OTHER}`, updatedAt: now() }) },
  essence: ({ updatedAt: _at, cover: _cover, ...rest }) => rest,
  files: data => {
    const json = JSON.stringify(data.project)
    const named = data.media.filter(item => !item.sfx).map(item => `vmedia-${item.id}`)
    return [...new Set([...named, ...[...localMedia].filter(id => json.includes(id.slice('vmedia-'.length)))])]
  },
  isOpen: id => window.location.pathname === '/video' && window.location.search.length > 1 && currentVideoProjectId() === id,
}

export const adapters: Adapter[] = [flyers, studio, drive, video]
