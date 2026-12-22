import { useEffect, useSyncExternalStore } from 'react'
import { sentAttachments, type AssistEntry } from '../../components/editor/AssistPanel'
import { requestToolAssist } from '../chat'
import { pickedModel } from '../ai-models'
import { spydaRequestHeaders } from '../spyda-api'
import { assetIdToRef, putAsset } from '../asset-store'
import type { Reference } from '../references'
import { applyStudioOperations, describeStudio, picturesUsed } from './assist'
import { batchSizeFor, buildBatches, buildReferences, engineFor, requestOutline, requestPages, type BuildEngine, type BuildLevel, type Outline } from './build'
import type { StudioDoc } from './model'
import { isStarterDoc } from './starter'
import { readChat, readDoc, saveDoc, writeChat } from './store'

/**
 * Spyda AI's work on each ebook or deck, kept outside the editor so it goes on
 * when the person leaves the page: a build keeps writing (and saving) every
 * batch they paid for, the chat is there when they come back, and a build that
 * was cut off by closing Spyda can continue from the page it reached.
 */

export type BuildProgress =
  | { stage: 'setup' }
  /** Spyda had nothing to go on and asked about the subject; the answer comes in the chat. */
  | { stage: 'question'; pages: number; level: BuildLevel; replace: boolean }
  | { stage: 'outline' }
  | { stage: 'writing'; done: number; to: number; total: number; spent: number }
  | { stage: 'finished'; done: number; total: number; spent: number; stopped?: string }

export type BuildPlan = { pages: number; level: BuildLevel; engine: BuildEngine; replace: boolean }
export type Build = { topic: string; attached: Reference[]; progress: BuildProgress; plan?: BuildPlan; outline?: Outline; written?: number }
export type StudioSession = { entries: AssistEntry[]; build: Build | null; busy: boolean }

/** An open editor: changes go through it, so they show at once and can be undone. */
type Editor = { change: (update: (doc: StudioDoc) => StudioDoc) => void; read: () => StudioDoc; show: (pageId: string | null) => void }

const EMPTY: StudioSession = { entries: [], build: null, busy: false }
const MAX_ENTRIES = 80
const sessions = new Map<string, StudioSession>()
const editors = new Map<string, Editor>()
const stopping = new Set<string>()
const restored = new Map<string, Promise<void>>()
const listeners = new Set<() => void>()

export const readSession = (id: string) => sessions.get(id) ?? EMPTY

function patch(id: string, update: (session: StudioSession) => Partial<StudioSession>) {
  const current = readSession(id)
  const next = { ...current, ...update(current) }
  next.entries = next.entries.slice(-MAX_ENTRIES)
  sessions.set(id, next)
  listeners.forEach(listener => listener())
  void writeChat(id, { entries: next.entries, build: next.build })
}

/** The chat as it was left. A build still marked as running was cut off by closing Spyda. */
export function restoreSession(id: string) {
  let work = restored.get(id)
  if (!work) {
    work = readChat<Pick<StudioSession, 'entries' | 'build'>>(id).then(saved => {
      if (!saved || sessions.has(id)) return
      sessions.set(id, { entries: Array.isArray(saved.entries) ? saved.entries : [], build: afterClosing(saved.build ?? null), busy: false })
      listeners.forEach(listener => listener())
    })
    restored.set(id, work)
  }
  return work
}

export function afterClosing(build: Build | null): Build | null {
  if (!build) return null
  const { progress } = build
  if (progress.stage === 'outline') return { ...build, progress: { stage: 'setup' } }
  if (progress.stage !== 'writing') return build
  return { ...build, progress: { stage: 'finished', done: progress.done, total: progress.total, spent: progress.spent, stopped: 'Spyda was closed while this was being written, so the batch it was on may be charged but missing.' } }
}

export function useStudioSession(id: string): StudioSession {
  useEffect(() => { void restoreSession(id) }, [id])
  return useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener) }, () => readSession(id))
}

export function registerEditor(id: string, editor: Editor) {
  editors.set(id, editor)
  return () => { if (editors.get(id) === editor) editors.delete(id) }
}

/** True while Spyda AI is working on any document: closing the tab now would cut it off. */
export const anyBusy = () => [...sessions.values()].some(session => session.busy)

const newId = () => `${Date.now()}-${Math.random()}`
export const say = (id: string, text: string, extra: Partial<AssistEntry> = {}) =>
  patch(id, session => ({ entries: [...session.entries, { id: newId(), role: 'assistant', text, ...extra }] }))
export const hear = (id: string, text: string, attached: Reference[]) =>
  patch(id, session => ({ entries: [...session.entries, { id: newId(), role: 'user', text, attachments: sentAttachments(attached) }] }))
export const setBuild = (id: string, build: Build | null) => patch(id, () => ({ build }))
export const stopBuild = (id: string) => { stopping.add(id) }

const current = (id: string): StudioDoc => {
  const doc = editors.get(id)?.read() ?? readDoc(id)
  if (!doc) throw new Error('This document was deleted.')
  return doc
}

/** Changes the document where it is: the open editor, or the saved copy. Either way it is saved now. */
function change(id: string, update: (doc: StudioDoc) => StudioDoc) {
  const editor = editors.get(id)
  if (editor) { editor.change(update); saveDoc(editor.read()) } else saveDoc(update(current(id)))
}

/** The person's pictures that Spyda placed are stored like any upload. */
async function storePictures(operations: unknown[], pictures: string[]) {
  const stored: string[] = []
  for (const number of picturesUsed(operations)) {
    const source = pictures[number - 1]
    if (source) stored[number - 1] = assetIdToRef(await putAsset(await (await fetch(source)).blob()))
  }
  return stored
}

const headersNow = (model = pickedModel('tools')) => spydaRequestHeaders({ openai: '', groq: '' }, model)

/** An ordinary request: the document out as JSON, checked operations back in, one undo step. */
export async function runEdit(id: string, instruction: string, attached: Reference[], page: number) {
  if (readSession(id).busy) return
  patch(id, () => ({ busy: true }))
  try {
    const asked = current(id)
    const result = await requestToolAssist('studio', { instruction, document: describeStudio(asked, Math.min(page, asked.pages.length - 1)), attached }, await headersNow())
    const pictures = await storePictures(result.operations, result.pictures)
    // Applied to the document as it is now: edits made while Spyda worked are kept.
    const applied = applyStudioOperations(current(id), result.operations, pictures)
    if (applied.applied) {
      change(id, () => applied.doc)
      editors.get(id)?.show(applied.addedPageIds[0] ?? null)
    }
    const note = !result.operations.length ? '' : !applied.applied
      ? ' No changes could be applied.'
      : applied.skipped ? ` (${applied.skipped} change${applied.skipped > 1 ? 's' : ''} skipped.)` : ''
    say(id, `${result.reply}${note}`, { by: result.by })
  } catch (error) {
    say(id, error instanceof Error ? error.message : 'Spyda AI could not change the document.', { error: true })
  } finally {
    patch(id, () => ({ busy: false }))
  }
}

/** One build per document, even with Spyda open in two tabs. */
async function alone(id: string, work: () => Promise<void>) {
  if (typeof navigator === 'undefined' || !navigator.locks) return work()
  await navigator.locks.request(`spyda-build-${id}`, { ifAvailable: true }, async lock => {
    if (!lock) { say(id, 'This is already being built in another Spyda tab.', { error: true }); return }
    await work()
  })
}

/**
 * Plans the outline (free), then writes and charges the pages a few at a time;
 * each batch is one undo step and is saved as it lands. `resume` goes on from
 * the last page written, with the same plan.
 */
export async function runBuild(id: string, plan: BuildPlan, resume = false) {
  const build = readSession(id).build
  if (!build || readSession(id).busy) return
  patch(id, () => ({ busy: true }))
  stopping.delete(id)
  try { await alone(id, () => write(id, build, plan, resume)) } finally { patch(id, () => ({ busy: false })) }
}

async function write(id: string, build: Build, plan: BuildPlan, resume: boolean) {
  const { topic, attached } = build
  const { level, engine, replace } = plan
  const before = build.progress.stage === 'finished' ? build.progress : null
  let outline = resume ? build.outline : undefined
  let done = resume && outline ? before?.done ?? 0 : 0
  let written = resume && outline ? build.written ?? 0 : 0
  let spent = resume && outline ? before?.spent ?? 0 : 0
  let total = outline?.pages.length ?? plan.pages
  const update = (progress: BuildProgress) => patch(id, session => ({ build: session.build ? { ...session.build, plan, outline, written, progress } : session.build }))
  if (!outline) update({ stage: 'outline' })
  const asked = current(id)
  const noun = asked.kind === 'ebook' ? 'pages' : 'slides'
  try {
    const headers = await headersNow(engine === 'gpt' ? 'openai-astra' : engine)
    const references = await buildReferences(topic, attached)
    const base = { topic, level, engine, kind: asked.kind, pageSize: { width: asked.size.width, height: asked.size.height }, references }
    if (!outline) {
      const planned = await requestOutline({ ...base, pages: plan.pages }, headers)
      if (!planned.outline) {
        // Nothing to go on (a named project with no details or readable website): ask, charge nothing.
        update({ stage: 'question', pages: plan.pages, level, replace })
        say(id, planned.question || 'Tell me more about what this is for, and I will plan it.')
        return
      }
      outline = planned.outline
      total = outline.pages.length
    }
    // A blank starter, or the document being replaced, gives way to the new pages once the first batch lands.
    const starter = !written && (isStarterDoc(asked) || replace) ? new Set(asked.pages.map(item => item.id)) : null
    // The template's design guides the first pages only when no reference picture sets the look.
    const styleSample = !written && replace && !isStarterDoc(asked) && !references.some(item => item.image) ? describeStudio(asked, 0).pages.slice(0, 2) : []
    for (const [from, to] of buildBatches(total, batchSizeFor(level, engine), done + 1)) {
      if (stopping.has(id)) break
      update({ stage: 'writing', done, to, total, spent })
      const recent = describeStudio(current(id), 0).pages.filter(item => !starter?.has(item.id)).slice(-2)
      const result = await requestPages({ ...base, outline, from, to, recent, styleSample: written ? [] : styleSample }, headers)
      spent += result.billing?.creditsCharged ?? 0
      const pictures = await storePictures(result.operations, result.pictures)
      const applied = applyStudioOperations(current(id), result.operations, pictures)
      if (applied.applied) {
        const kept = starter ? applied.doc.pages.filter(item => !starter.has(item.id)) : applied.doc.pages
        change(id, () => (kept.length ? { ...applied.doc, pages: kept } : applied.doc))
        if (!written) editors.get(id)?.show(applied.addedPageIds[0] ?? null)
        written += applied.addedPageIds.length
      }
      done = to
    }
    const stopped = done < total ? 'You stopped the build.' : undefined
    update({ stage: 'finished', done, total, spent, stopped })
    say(id, stopped
      ? `Stopped after ${written} ${noun} of "${outline.title}". Press Continue any time to write the rest.`
      : `Built "${outline.title}": ${written} ${noun}, ${spent.toLocaleString()} credits. Ask me to change anything.`)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Spyda AI could not build the document.'
    if (written) update({ stage: 'finished', done, total, spent, stopped: message })
    else update({ stage: 'setup' })
    say(id, written ? `${message} The ${written} ${noun} already written are kept.` : message, { error: true })
  }
}
