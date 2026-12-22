/**
 * Turning uploads into Drive items, and Drive items into downloads.
 *
 * Word, Excel, CSV, PowerPoint, text, Markdown and web pages become Spyda
 * Docs, Sheets and Slides so they open for editing; anything else is kept as
 * it is and opens in Drive's preview.
 */
import { strToU8, zipSync } from 'fflate'
import {
  addStudioItem, createDoc, createFile, createFolder, createSheet, descendants, extension, readDocHtml, readDrive, readFileBlob, readSheetData,
  type DriveItem,
} from './store'
import { docxToHtml, htmlToDocx, pptxToStudio, workbookToXlsx, xlsxToWorkbook } from './office'
import { markdownToHtml, sanitizeHtml, textToHtml } from './sanitize'
import { Evaluator, displayRows, parseCSV, sheetFromRows, type Workbook } from './sheet-engine'
import { readDoc as readStudioDoc, saveDoc as saveStudioDoc, studioReady } from '../studio/model'
import { exportDoc } from '../studio/export'

const baseName = (name: string) => name.replace(/\.[^.]+$/, '') || name

/** The top-left corner of a workbook, for the Drive card. */
export function gridPreview(workbook: Workbook) {
  const sheet = workbook.sheets[0]
  if (!sheet) return []
  return displayRows(sheet, new Evaluator(workbook), 9, 6)
}

export const OPENS_AS: Record<string, 'doc' | 'sheet' | 'slides'> = {
  docx: 'doc', txt: 'doc', md: 'doc', markdown: 'doc', html: 'doc', htm: 'doc', rtf: 'doc',
  xlsx: 'sheet', xlsm: 'sheet', csv: 'sheet', tsv: 'sheet',
  pptx: 'slides',
}

export const UPLOAD_ACCEPT = '*/*'

/** Old binary Office formats Spyda keeps as files, with a hint to save them in the new format. */
const LEGACY = new Set(['doc', 'xls', 'ppt'])

export type ImportResult = { item: DriveItem; converted: boolean; note?: string }

export async function importFile(file: File, parentId: string | null): Promise<ImportResult> {
  const ext = extension(file.name)
  const name = baseName(file.name)
  try {
    switch (ext) {
      case 'docx': return { item: await createDoc(name, parentId, docxToHtml(await file.arrayBuffer())), converted: true }
      case 'txt': return { item: await createDoc(name, parentId, textToHtml(await file.text())), converted: true }
      case 'md': case 'markdown': return { item: await createDoc(name, parentId, markdownToHtml(await file.text())), converted: true }
      case 'html': case 'htm': {
        const text = await file.text()
        const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(text)?.[1] ?? text
        return { item: await createDoc(name, parentId, sanitizeHtml(body)), converted: true }
      }
      case 'xlsx': case 'xlsm': {
        const workbook = xlsxToWorkbook(await file.arrayBuffer())
        return { item: await createSheet(name, parentId, workbook, gridPreview(workbook)), converted: true }
      }
      case 'csv': case 'tsv': {
        const rows = parseCSV(await file.text(), ext === 'tsv' ? '\t' : undefined)
        const workbook: Workbook = { sheets: [sheetFromRows(name.slice(0, 31) || 'Sheet1', rows)] }
        return { item: await createSheet(name, parentId, workbook, gridPreview(workbook)), converted: true }
      }
      case 'pptx': {
        const doc = await pptxToStudio(await file.arrayBuffer(), name)
        saveStudioDoc(doc)
        const item = addStudioItem(doc.id, parentId)
        if (item) return { item, converted: true }
        break
      }
    }
  } catch (error) {
    // A file Spyda cannot read is still kept, so nothing the user uploads is lost.
    const item = await createFile(file, file.name, parentId)
    return { item, converted: false, note: `${file.name} could not be opened for editing (${error instanceof Error ? error.message : 'unreadable'}), so it was kept as a file.` }
  }
  const item = await createFile(file, file.name, parentId)
  return { item, converted: false, note: LEGACY.has(ext) ? `${file.name} uses an old Office format. Save it as .${ext}x to edit it in Spyda.` : undefined }
}

/** Uploads a picked folder, keeping its subfolders. */
export async function importFiles(files: File[], parentId: string | null, onProgress?: (done: number, total: number) => void) {
  const folders = new Map<string, string | null>()
  const results: ImportResult[] = []
  let done = 0
  for (const file of files) {
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || ''
    let parent = parentId
    if (path.includes('/')) {
      const parts = path.split('/').slice(0, -1)
      let key = ''
      for (const part of parts) {
        key = key ? `${key}/${part}` : part
        if (!folders.has(key)) folders.set(key, createFolder(part, parent).id)
        parent = folders.get(key) ?? parent
      }
    }
    results.push(await importFile(file, parent))
    onProgress?.(++done, files.length)
  }
  return results
}

/* ── downloads ─────────────────────────────────────────────────────── */

const safeName = (name: string) => name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Untitled'

export type DownloadPlan = { name: string; produce: () => Promise<Blob> }

/** The file a Drive item downloads as. */
export function downloadPlan(item: DriveItem): DownloadPlan | null {
  const name = safeName(item.name)
  switch (item.kind) {
    case 'doc': return { name: `${name}.docx`, produce: async () => htmlToDocx(await readDocHtml(item.id), item.name) }
    case 'sheet': return { name: `${name}.xlsx`, produce: async () => { const data = await readSheetData<Workbook>(item.id); if (!data) throw new Error('This spreadsheet is empty.'); return workbookToXlsx(data) } }
    case 'slides': case 'ebook': {
      const format = item.kind === 'slides' ? 'pptx' : 'epub'
      return { name: `${name}.${format}`, produce: async () => { await studioReady(); const doc = item.studioId ? readStudioDoc(item.studioId) : null; if (!doc) throw new Error('This file is missing.'); return exportDoc(doc, format) } }
    }
    case 'file': return { name: item.name, produce: async () => { const blob = await readFileBlob(item.id); if (!blob) throw new Error('This file is missing from this device.'); return blob } }
    case 'folder': return {
      name: `${name}.zip`,
      produce: async () => {
        const items = readDrive()
        const entries: Record<string, Uint8Array> = {}
        const pathOf = (child: DriveItem) => { const parts: string[] = []; let current: DriveItem | undefined = child; while (current && current.id !== item.id) { parts.unshift(safeName(current.name)); current = items.find(other => other.id === current!.parentId) } return parts }
        for (const child of descendants(items, item.id)) {
          if (child.trashedAt) continue
          if (child.kind === 'folder') { entries[`${pathOf(child).join('/')}/`] = new Uint8Array(); continue }
          const plan = downloadPlan(child)
          if (!plan) continue
          const parts = pathOf(child)
          parts[parts.length - 1] = plan.name
          let path = parts.join('/')
          for (let n = 2; entries[path]; n++) path = parts.join('/').replace(/(\.[^.]+)?$/, ` (${n})$1`)
          try { entries[path] = new Uint8Array(await (await plan.produce()).arrayBuffer()) } catch { /* skip files that are missing */ }
        }
        if (!Object.keys(entries).length) entries['Empty folder.txt'] = strToU8('This folder was empty.')
        return new Blob([zipSync(entries) as BlobPart], { type: 'application/zip' })
      },
    }
  }
  return null
}
