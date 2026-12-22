import { supabase } from '../supabase'
import { CloudDown, FileTooBig, type Cloud } from './engine'
import type { SyncKind } from './deletions'

/** The person's account in Supabase: a row per project (`user_projects`) and its files (the private `user-files` bucket). */

const TABLE = 'user_projects'
const BUCKET = 'user-files'
const PAGE = 1000
export const MAX_FILE = 50 * 1024 * 1024
/** The database side has not been set up yet (its migration was not run). */
export class NotSetUp extends CloudDown {}

function check(error: { code?: string; message?: string } | null) {
  if (!error) return
  if (error.code === 'PGRST205' || error.code === '42P01') throw new NotSetUp(error.message)
  // A rule refused this one project (too large, too many); anything else is the connection or the account.
  if (error.code === '23514' || error.code === '54000') throw new Error(error.message)
  throw new CloudDown(error.message)
}

export function accountCloud(userId: string): Cloud {
  const files = supabase.storage.from(BUCKET)
  const path = (name: string) => `${userId}/${name}`
  const table = () => supabase.from(TABLE)
  return {
    async list() {
      const rows = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await table().select('kind,id,rev,deleted,modified_at,updated_at,files').eq('user_id', userId).order('kind').order('id').range(from, from + PAGE - 1)
        check(error)
        for (const row of data ?? []) rows.push({ kind: row.kind as SyncKind, id: row.id as string, rev: Number(row.rev), deleted: row.deleted as boolean, modifiedAt: row.modified_at as string, changedAt: row.updated_at as string, files: (row.files ?? []) as string[] })
        if ((data?.length ?? 0) < PAGE) return rows
      }
    },
    async read(kind, id) {
      const { data, error } = await table().select('payload,files,modified_at,rev,deleted').eq('user_id', userId).eq('kind', kind).eq('id', id).maybeSingle()
      check(error)
      return data ? { payload: data.payload, files: data.files ?? [], modifiedAt: data.modified_at, rev: Number(data.rev), deleted: data.deleted } : null
    },
    async write({ kind, id, payload, files: names, modifiedAt }, expect) {
      const values = { payload, files: names, modified_at: modifiedAt, deleted: false }
      if (expect === null) {
        const { data, error } = await table().insert({ user_id: userId, kind, id, ...values }).select('rev').single()
        if (error?.code === '23505') return null
        check(error)
        return Number(data!.rev)
      }
      const { data, error } = await table().update(values).eq('user_id', userId).eq('kind', kind).eq('id', id).eq('rev', expect).select('rev')
      check(error)
      return data?.length ? Number(data[0].rev) : null
    },
    async remove(kind, id, expect) {
      const { data, error } = await table().update({ deleted: true }).eq('user_id', userId).eq('kind', kind).eq('id', id).eq('rev', expect).select('rev')
      check(error)
      return Boolean(data?.length)
    },
    async clear(kind, id) {
      const { error } = await table().update({ payload: 'null', files: [] }).eq('user_id', userId).eq('kind', kind).eq('id', id).eq('deleted', true)
      check(error)
    },
    async fileNames() {
      const names = new Set<string>()
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await files.list(userId, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } })
        if (error) throw new CloudDown(error.message)
        data.forEach(file => names.add(file.name))
        if (data.length < PAGE) return names
      }
    },
    async putFile(name, blob) {
      if (blob.size > MAX_FILE) throw new FileTooBig(name)
      const { error } = await files.upload(path(name), blob, { upsert: false, contentType: blob.type || 'application/octet-stream', cacheControl: '31536000' })
      if (!error) return
      const status = Number((error as { statusCode?: string | number }).statusCode ?? (error as { status?: number }).status)
      if (status === 409 || /already exists/i.test(error.message)) return
      // Too large for the project's own limit, or the account's space is used up: it stays on this device.
      if (status === 413 || status === 403 || /maximum allowed size|row-level security/i.test(error.message)) throw new FileTooBig(name)
      throw new CloudDown(error.message)
    },
    async getFile(name) {
      const { data, error } = await files.download(path(name))
      if (!error) return data
      const status = Number((error as { status?: number; originalError?: { status?: number } }).status ?? (error as { originalError?: { status?: number } }).originalError?.status)
      if (status === 400 || status === 404) return null
      throw new CloudDown(error.message)
    },
    async dropFiles(names) {
      for (let at = 0; at < names.length; at += 100) await files.remove(names.slice(at, at + 100).map(path))
    },
  }
}
