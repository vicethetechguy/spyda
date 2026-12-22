import { clearDeleted, syncKey, wasDeleted, type SyncKind } from './deletions'

/**
 * Keeps the projects on this device and in the person's account the same.
 *
 * Every project is one row in the account with a revision number that changes
 * on each write. This device remembers, per project, the revision and the
 * contents it last agreed on, which tells apart "changed here", "changed on
 * another device" and "changed on both". Rules that keep work safe:
 *   - missing here is never deleted there; only an explicit delete is;
 *   - a write names the revision it replaces, so it cannot overwrite a newer one;
 *   - when both sides really changed, both versions are kept.
 */

export type Row = { kind: SyncKind; id: string; rev: number; deleted: boolean; modifiedAt: string; changedAt: string; files: string[] }
export type Body = { payload: string; files: string[]; modifiedAt: string; rev: number; deleted: boolean }

export type Cloud = {
  list(): Promise<Row[]>
  read(kind: SyncKind, id: string): Promise<Body | null>
  /** The new revision, or null when `expect` (null: no row yet) is no longer the current one. */
  write(row: { kind: SyncKind; id: string; payload: string; files: string[]; modifiedAt: string }, expect: number | null): Promise<number | null>
  remove(kind: SyncKind, id: string, expect: number): Promise<boolean>
  /** Empties a row deleted long ago. */
  clear(kind: SyncKind, id: string): Promise<void>
  fileNames(): Promise<Set<string>>
  putFile(name: string, blob: Blob): Promise<void>
  getFile(name: string): Promise<Blob | null>
  dropFiles(names: string[]): Promise<void>
}

export type Adapter<T = any> = {
  kind: SyncKind
  /** Runs before each pass over this kind. */
  prepare?(): Promise<void> | void
  /** `version` changes with every change that matters; it is cheap, the contents are read only when it moved. */
  list(): Array<{ id: string; version: string; modifiedAt: string }>
  /** Null: not fit to send now (half loaded, just removed). */
  read(id: string): Promise<T | null>
  /** False: it cannot be stored yet, try on a later pass. */
  write(id: string, data: T): Promise<boolean | void>
  remove(id: string): Promise<void> | void
  /** Keeps a second version beside the first, under a new name. */
  copy(data: T): Promise<void> | void
  /** What counts as a change, without dates and previews. */
  essence(data: T): unknown
  /** What would be lost if the other version won. Default: all of `essence`. */
  work?(data: T): unknown
  /** Names of the files the project uses. */
  files(data: T): string[]
  file(name: string): Promise<Blob | null>
  dropFile(name: string): Promise<void>
  /** Being edited on this screen: it is not replaced underneath the person. */
  isOpen(id: string): boolean
}

/** What this device and the account last agreed on for one project. */
export type Base = { owner: string; rev: number; version: string; hash: string; files: string[]; whole: boolean }
export type Memory = {
  load(): Promise<Map<string, Base>>
  set(key: string, base: Base): Promise<void>
  delete(key: string): Promise<void>
}

export type SyncResult = { sent: number; received: number; copies: number; failed: number; /** Files over the size limit, still only on this device. */ tooBig: number; /** Open here and newer in the account. */ newer: string[] }

export class FileTooBig extends Error {}
/** The account cannot be reached or refused everything: stop this pass. */
export class CloudDown extends Error {}

const INLINE = /"data:[\w.+-]+\/[\w.+-]+;base64,[A-Za-z0-9+/=]{20000,}"/g
const INLINE_REF = /"spyda-inline:(inline-[0-9a-f]{64})"/g
const GONE_AFTER = 7 * 86_400_000

/** JSON with keys in one order, so the same contents always read the same. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(item => canonical(item === undefined ? null : item)).join(',')}]`
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record).filter(key => record[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

export async function sha256(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Pictures written inside a project travel once, as files named after their contents, not with every save. */
export async function liftInline(json: string) {
  const found = new Map<string, string>()
  for (const [match] of json.matchAll(INLINE)) if (!found.has(match)) found.set(match, `inline-${await sha256(match)}`)
  return { json: found.size ? json.replace(INLINE, match => `"spyda-inline:${found.get(match)}"`) : json, files: new Map([...found].map(([match, name]) => [name, new Blob([match.slice(1, -1)], { type: 'text/plain' })])) }
}

export class SyncEngine {
  private bases = new Map<string, Base>()
  private inCloud: Set<string> | null = null
  private cleaned = false
  /** Projects whose files did not all go up are tried again once per visit. */
  private retried = new Set<string>()

  private owner: string
  private cloud: Cloud
  private memory: Memory
  private adapters: Adapter[]
  constructor(owner: string, cloud: Cloud, memory: Memory, adapters: Adapter[]) {
    this.owner = owner
    this.cloud = cloud
    this.memory = memory
    this.adapters = adapters
  }

  async pass(onProgress?: (done: number, total: number) => void): Promise<SyncResult> {
    const result: SyncResult = { sent: 0, received: 0, copies: 0, failed: 0, tooBig: 0, newer: [] }
    this.bases = await this.memory.load()
    const rows = await this.cloud.list()
    const byKey = new Map(rows.map(row => [syncKey(row.kind, row.id), row]))
    let done = 0
    for (const adapter of this.adapters) {
      await adapter.prepare?.()
      const local = new Map(adapter.list().map(item => [item.id, item]))
      // Newest first, so what the person wants next arrives first.
      const ids = [...new Set([...local.keys(), ...rows.filter(row => row.kind === adapter.kind).map(row => row.id)])]
        .sort((a, b) => String(byKey.get(syncKey(adapter.kind, b))?.modifiedAt ?? '').localeCompare(String(byKey.get(syncKey(adapter.kind, a))?.modifiedAt ?? '')))
      for (const id of ids) {
        try { await this.one(adapter, id, byKey.get(syncKey(adapter.kind, id)), result) } catch (error) {
          if (error instanceof CloudDown) throw error
          result.failed += 1
          console.warn('Spyda could not sync one project.', error)
        }
        onProgress?.(++done, Math.max(done, rows.length))
      }
    }
    for (const base of this.bases.values()) if (base.owner === this.owner && !base.whole) result.tooBig += 1
    if (!this.cleaned) { this.cleaned = true; await this.clean(rows).catch(() => undefined) }
    return result
  }

  private async one(adapter: Adapter, id: string, row: Row | undefined, result: SyncResult) {
    const key = syncKey(adapter.kind, id)
    const base = this.bases.get(key)
    // Another account's project, left on this shared device: never sent to this one.
    if (base && base.owner !== this.owner) return
    // Read now, not at the start of the pass: a long pass must not act on an old picture.
    const local = adapter.list().find(item => item.id === id)

    if (wasDeleted(key)) {
      if (!local) {
        // Deleted here. If it was changed on another device since, that work wins and it comes back.
        const same = row && !row.deleted && base && row.rev === base.rev
        if (same && !await this.cloud.remove(adapter.kind, id, row.rev)) return
        await clearDeleted(key)
        await this.forget(key)
        if (!row || row.deleted || same) return
      } else await clearDeleted(key)
    }

    if (!local) {
      if (!row || row.deleted) return void (base && await this.forget(key))
      return this.pull(adapter, id, row, result)
    }

    const data = !base || local.version !== base.version ? await adapter.read(id) : undefined
    if (data === null) return
    const hash = data === undefined ? base!.hash : await sha256(canonical(adapter.essence(data)))
    const changedHere = !base || hash !== base.hash

    if (!row) return this.push(adapter, id, local, null, result)
    if (row.deleted) {
      // Deleted on another device: gone here too, unless it was worked on here since.
      if (base && !changedHere) {
        if (adapter.isOpen(id)) return
        await adapter.remove(id)
        await clearDeleted(key)
        return this.forget(key)
      }
      return this.push(adapter, id, local, row.rev, result)
    }

    if (base && row.rev === base.rev) {
      if (changedHere) return this.push(adapter, id, local, row.rev, result)
      if (!base.whole && !this.retried.has(key)) { this.retried.add(key); return this.push(adapter, id, local, row.rev, result) }
      if (local.version !== base.version) await this.agree(key, { ...base, version: local.version })
      return
    }

    // Changed on another device.
    if (base && !changedHere) {
      if (adapter.isOpen(id)) { result.newer.push(key); return }
      return this.pull(adapter, id, row, result)
    }
    return this.both(adapter, id, local, data ?? await adapter.read(id), hash, row, result)
  }

  /** Both sides changed (or this device never knew they were the same project). */
  private async both(adapter: Adapter, id: string, local: { version: string; modifiedAt: string }, mine: unknown, hash: string, row: Row, result: SyncResult) {
    const body = await this.cloud.read(adapter.kind, id)
    if (!body || body.deleted || mine === null) return
    const theirs = await this.unpack(body.payload)
    if (await sha256(canonical(adapter.essence(theirs))) === hash) {
      return this.agree(syncKey(adapter.kind, id), { owner: this.owner, rev: body.rev, version: local.version, hash, files: body.files, whole: true })
    }
    const work = adapter.work ?? adapter.essence
    const clash = canonical(work(mine)) !== canonical(work(theirs))
    const keepMine = adapter.isOpen(id) || Date.parse(local.modifiedAt) >= Date.parse(row.modifiedAt)
    if (clash) { await adapter.copy(keepMine ? theirs : mine); result.copies += 1 }
    if (keepMine) return this.push(adapter, id, local, body.rev, result)
    return this.pull(adapter, id, row, result)
  }

  private async push(adapter: Adapter, id: string, local: { version: string; modifiedAt: string }, expect: number | null, result: SyncResult) {
    const data = await adapter.read(id)
    if (data === null) return
    const hash = await sha256(canonical(adapter.essence(data)))
    const lifted = await liftInline(JSON.stringify(data))
    const cloudFiles = (this.inCloud ??= await this.cloud.fileNames())
    const files = [...new Set([...adapter.files(data), ...lifted.files.keys()])]
    let whole = true
    // Files first: a row never names a file that was not at least tried.
    for (const name of files) {
      if (cloudFiles.has(name)) continue
      const blob = lifted.files.get(name) ?? await adapter.file(name)
      // Already gone from this device too: there is nothing to send or to lose.
      if (!blob) continue
      try { await this.cloud.putFile(name, blob); cloudFiles.add(name) } catch (error) {
        if (!(error instanceof FileTooBig)) throw error
        if (lifted.files.has(name)) throw error
        whole = false
      }
    }
    const rev = await this.cloud.write({ kind: adapter.kind, id, payload: lifted.json, files, modifiedAt: local.modifiedAt }, expect)
    // Someone else was first: the next pass sees their version.
    if (rev === null) return
    await this.agree(syncKey(adapter.kind, id), { owner: this.owner, rev, version: local.version, hash, files, whole })
    result.sent += 1
  }

  private async pull(adapter: Adapter, id: string, row: Row, result: SyncResult) {
    const body = await this.cloud.read(adapter.kind, id)
    if (!body || body.deleted) return
    const data = await this.unpack(body.payload)
    if (await adapter.write(id, data) === false) return
    const local = adapter.list().find(item => item.id === id)
    const stored = local && await adapter.read(id)
    if (!local || !stored) return
    await this.agree(syncKey(adapter.kind, id), { owner: this.owner, rev: body.rev, version: local.version, hash: await sha256(canonical(adapter.essence(stored))), files: body.files, whole: true })
    void row
    result.received += 1
  }

  private async unpack(payload: string): Promise<any> {
    const values = new Map<string, string>()
    for (const [, name] of payload.matchAll(INLINE_REF)) {
      if (values.has(name)) continue
      const blob = await this.cloud.getFile(name)
      if (!blob) throw new Error('A picture of this project has not arrived yet.')
      values.set(name, await blob.text())
    }
    return JSON.parse(values.size ? payload.replace(INLINE_REF, (_match, name) => JSON.stringify(values.get(name))) : payload)
  }

  private async agree(key: string, base: Base) { this.bases.set(key, base); await this.memory.set(key, base) }
  private async forget(key: string) { this.bases.delete(key); await this.memory.delete(key) }

  /** Files of projects deleted over a week ago, unless another project uses them. */
  private async clean(rows: Row[]) {
    const old = rows.filter(row => row.deleted && row.files.length && Date.now() - Date.parse(row.changedAt) > GONE_AFTER)
    if (!old.length) return
    const used = new Set(rows.filter(row => !old.includes(row)).flatMap(row => row.files))
    for (const base of this.bases.values()) base.files.forEach(name => used.add(name))
    const gone = [...new Set(old.flatMap(row => row.files))].filter(name => !used.has(name))
    if (gone.length) await this.cloud.dropFiles(gone)
    for (const row of old) await this.cloud.clear(row.kind, row.id)
  }
}

/**
 * Signing out, or another person signing in: takes one account's projects off
 * this device, but only those that are completely in the account and were not
 * changed since. Anything else stays.
 */
export async function takeOffDevice(owner: string, memory: Memory, adapters: Adapter[]) {
  const bases = await memory.load()
  const staying = new Set<string>()
  const leaving: Array<{ adapter: Adapter; id: string; key: string; base: Base }> = []
  for (const adapter of adapters) {
    for (const item of adapter.list()) {
      const key = syncKey(adapter.kind, item.id)
      const base = bases.get(key)
      const data = await adapter.read(item.id)
      const same = base && base.owner === owner && base.whole && data !== null
        && (item.version === base.version || await sha256(canonical(adapter.essence(data))) === base.hash)
      if (same) leaving.push({ adapter, id: item.id, key, base })
      else (data === null ? base?.files ?? [] : adapter.files(data)).forEach(name => staying.add(name))
    }
  }
  for (const { adapter, id, key, base } of leaving) {
    await adapter.remove(id)
    await clearDeleted(key)
    await memory.delete(key)
    for (const name of base.files) if (!staying.has(name)) await adapter.dropFile(name).catch(() => undefined)
  }
  return leaving.length
}
