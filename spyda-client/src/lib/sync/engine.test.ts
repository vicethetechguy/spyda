import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDeleted, noteDeleted } from './deletions'
import { CloudDown, FileTooBig, SyncEngine, canonical, liftInline, takeOffDevice, type Adapter, type Base, type Cloud, type Memory, type Row } from './engine'

type Doc = { id: string; title: string; text: string; updatedAt: string; pictures?: string[] }

/** Every save is a little later than the one before, on any device. */
let clock = 0

/** The account, shared by every device in a test. */
function account() {
  const rows = new Map<string, Row & { payload: string }>()
  const files = new Map<string, Blob>()
  const state = { down: false, uploads: 0, rev: 0 }
  const key = (kind: string, id: string) => `${kind}:${id}`
  const up = () => { if (state.down) throw new CloudDown('offline') }
  const cloud: Cloud = {
    list: async () => { up(); return [...rows.values()].map(({ payload: _payload, ...row }) => ({ ...row })) },
    read: async (kind, id) => { up(); const row = rows.get(key(kind, id)); return row ? { ...row } : null },
    write: async ({ kind, id, payload, files: names, modifiedAt }, expect) => {
      up()
      const row = rows.get(key(kind, id))
      if ((row?.rev ?? null) !== expect) return null
      rows.set(key(kind, id), { kind, id, payload, files: names, modifiedAt, changedAt: modifiedAt, deleted: false, rev: ++state.rev })
      return state.rev
    },
    remove: async (kind, id, expect) => { up(); const row = rows.get(key(kind, id)); if (row?.rev !== expect) return false; rows.set(key(kind, id), { ...row, deleted: true, rev: ++state.rev, changedAt: new Date().toISOString() }); return true },
    clear: async (kind, id) => { const row = rows.get(key(kind, id))!; rows.set(key(kind, id), { ...row, payload: 'null', files: [] }) },
    fileNames: async () => { up(); return new Set(files.keys()) },
    putFile: async (name, blob) => { up(); if (blob.size > 200_000) throw new FileTooBig(name); state.uploads += 1; files.set(name, blob) },
    getFile: async name => { up(); return files.get(name) ?? null },
    dropFiles: async names => names.forEach(name => files.delete(name)),
  }
  return { cloud, rows, files, state }
}

function device(shared: ReturnType<typeof account>, owner = 'me', kept?: Map<string, Base>) {
  const docs = new Map<string, Doc>()
  const files = new Map<string, Blob>()
  const bases = kept ?? new Map<string, Base>()
  const state = { open: '' }
  const memory: Memory = { load: async () => new Map(bases), set: async (key, base) => { bases.set(key, base) }, delete: async key => { bases.delete(key) } }
  const adapter: Adapter<Doc> = {
    kind: 'flyer',
    list: () => [...docs.values()].map(doc => ({ id: doc.id, version: doc.updatedAt, modifiedAt: doc.updatedAt })),
    read: async id => docs.get(id) ?? null,
    write: async (id, data) => { docs.set(id, data) },
    remove: id => { docs.delete(id) },
    copy: data => { docs.set(`${data.id}-copy`, { ...data, id: `${data.id}-copy`, title: `${data.title} (other device)` }) },
    essence: ({ updatedAt: _at, ...rest }) => rest,
    work: ({ text }) => text,
    files: data => data.pictures ?? [],
    file: async name => files.get(name) ?? null,
    dropFile: async name => { files.delete(name) },
    isOpen: id => state.open === id,
  }
  const engine = new SyncEngine(owner, shared.cloud, memory, [adapter])
  return {
    docs, files, bases, state, adapter, memory,
    sync: () => engine.pass(),
    save: (id: string, text: string, extra: Partial<Doc> = {}, at = Date.now() + ++clock) => docs.set(id, { ...(docs.get(id) ?? { id, title: id }), text, ...extra, updatedAt: new Date(at).toISOString() } as Doc),
    remove: (id: string) => { docs.delete(id); noteDeleted('flyer', id) },
  }
}

beforeEach(async () => { for (const id of ['a', 'b']) await clearDeleted(`flyer:${id}`); vi.spyOn(console, 'warn').mockImplementation(() => undefined) })

describe('Projects on two devices', () => {
  it('work made on one opens on the other, with its files', async () => {
    const cloud = account(); const laptop = device(cloud); const phone = device(cloud)
    laptop.files.set('pic', new Blob(['x']))
    laptop.save('a', 'hello', { pictures: ['pic'] })
    await laptop.sync()
    expect(await phone.sync()).toMatchObject({ received: 1 })
    expect(phone.docs.get('a')).toEqual(laptop.docs.get('a'))
    expect(await (await cloud.cloud.getFile('pic'))!.text()).toBe('x')
  })

  it('changes go both ways, and nothing is sent when nothing changed', async () => {
    const cloud = account(); const laptop = device(cloud); const phone = device(cloud)
    laptop.save('a', 'one'); await laptop.sync(); await phone.sync()
    phone.save('a', 'two'); await phone.sync(); await laptop.sync()
    expect(laptop.docs.get('a')?.text).toBe('two')
    expect(await laptop.sync()).toMatchObject({ sent: 0, received: 0 })
    // Saved again without a real change: not sent.
    laptop.save('a', 'two')
    expect(await laptop.sync()).toMatchObject({ sent: 0 })
  })

  it('keeps both versions when both devices changed the same project', async () => {
    const cloud = account(); const laptop = device(cloud); const phone = device(cloud)
    laptop.save('a', 'start'); await laptop.sync(); await phone.sync()
    laptop.save('a', 'from the laptop', {}, Date.now() + 1000)
    phone.save('a', 'from the phone', {}, Date.now() + 9000)
    await laptop.sync()
    expect(await phone.sync()).toMatchObject({ copies: 1 })
    await phone.sync(); await laptop.sync()
    for (const here of [laptop, phone]) {
      expect(here.docs.get('a')?.text).toBe('from the phone')
      expect(here.docs.get('a-copy')?.text).toBe('from the laptop')
    }
  })

  it('makes no copy when only the title differs, or when both ended up the same', async () => {
    const cloud = account(); const laptop = device(cloud); const phone = device(cloud)
    laptop.save('a', 'start'); await laptop.sync(); await phone.sync()
    laptop.save('a', 'same'); phone.save('a', 'same')
    await laptop.sync(); expect(await phone.sync()).toMatchObject({ copies: 0, sent: 0 })
    laptop.save('a', 'same', { title: 'A' }); phone.save('a', 'same', { title: 'B' }, Date.now() + 5000)
    await laptop.sync(); expect(await phone.sync()).toMatchObject({ copies: 0 }); await laptop.sync()
    expect(laptop.docs.get('a')?.title).toBe('B')
  })

  it('never swaps a project that is open, and keeps both when it is edited after that', async () => {
    const cloud = account(); const laptop = device(cloud); const phone = device(cloud)
    laptop.save('a', 'start'); await laptop.sync(); await phone.sync()
    laptop.save('a', 'newer'); await laptop.sync()
    phone.state.open = 'a'
    expect((await phone.sync()).newer).toEqual(['flyer:a'])
    expect(phone.docs.get('a')?.text).toBe('start')
    phone.save('a', 'kept typing')
    await phone.sync()
    expect(phone.docs.get('a')?.text).toBe('kept typing')
    expect(phone.docs.get('a-copy')?.text).toBe('newer')
  })
})

describe('Deleting', () => {
  it('goes to the other device', async () => {
    const cloud = account(); const laptop = device(cloud); const phone = device(cloud)
    laptop.save('a', 'x'); await laptop.sync(); await phone.sync()
    laptop.remove('a'); await laptop.sync()
    expect(cloud.rows.get('flyer:a')?.deleted).toBe(true)
    await phone.sync()
    expect(phone.docs.size).toBe(0)
  })

  it('a project that is only missing comes back instead of being deleted', async () => {
    const cloud = account(); const laptop = device(cloud)
    laptop.save('a', 'x'); await laptop.sync()
    laptop.docs.clear()
    await laptop.sync()
    expect(laptop.docs.get('a')?.text).toBe('x')
    expect(cloud.rows.get('flyer:a')?.deleted).toBe(false)
  })

  it('loses to work done elsewhere since', async () => {
    const cloud = account(); const laptop = device(cloud); const phone = device(cloud)
    laptop.save('a', 'x'); await laptop.sync(); await phone.sync()
    phone.save('a', 'more work'); await phone.sync()
    laptop.remove('a'); await laptop.sync()
    expect(laptop.docs.get('a')?.text).toBe('more work')
  })

  it('a project changed here after it was deleted there is kept', async () => {
    const cloud = account(); const laptop = device(cloud); const phone = device(cloud)
    laptop.save('a', 'x'); await laptop.sync(); await phone.sync()
    laptop.remove('a'); await laptop.sync()
    phone.save('a', 'still wanted'); await phone.sync(); await laptop.sync()
    expect(laptop.docs.get('a')?.text).toBe('still wanted')
  })
})

describe('When things go wrong', () => {
  it('without a connection nothing is lost and it sends later', async () => {
    const cloud = account(); const laptop = device(cloud)
    cloud.state.down = true
    laptop.save('a', 'x')
    await expect(laptop.sync()).rejects.toBeInstanceOf(CloudDown)
    expect(laptop.docs.size).toBe(1)
    cloud.state.down = false
    expect(await laptop.sync()).toMatchObject({ sent: 1 })
  })

  it('one broken project does not stop the others', async () => {
    const cloud = account(); const laptop = device(cloud); const phone = device(cloud)
    laptop.save('a', 'x'); laptop.save('b', 'y'); await laptop.sync()
    cloud.rows.get('flyer:a')!.payload = '{broken'
    expect(await phone.sync()).toMatchObject({ failed: 1, received: 1 })
  })

  it('a file over the limit stays here, the project still goes, and it is said', async () => {
    const cloud = account(); const laptop = device(cloud)
    laptop.files.set('movie', new Blob(['x'.repeat(300_000)]))
    laptop.save('a', 'x', { pictures: ['movie'] })
    expect(await laptop.sync()).toMatchObject({ sent: 1, tooBig: 1 })
  })
})

describe('Signing out and shared devices', () => {
  it('takes away only what is safely in the account', async () => {
    const cloud = account(); const laptop = device(cloud)
    laptop.files.set('pic', new Blob(['x'])); laptop.files.set('movie', new Blob(['x'.repeat(300_000)]))
    laptop.save('a', 'safe', { pictures: ['pic'] }); laptop.save('b', 'big', { pictures: ['movie'] })
    await laptop.sync()
    laptop.save('c', 'never sent')
    expect(await takeOffDevice('me', laptop.memory, [laptop.adapter])).toBe(1)
    expect([...laptop.docs.keys()]).toEqual(['b', 'c'])
    expect([...laptop.files.keys()]).toEqual(['movie'])
    expect(cloud.rows.get('flyer:a')?.deleted).toBe(false)
  })

  it('never sends one person\'s projects to another account', async () => {
    const mine = account(); const theirs = account()
    const laptop = device(mine)
    laptop.save('a', 'x'); await laptop.sync()
    laptop.save('a', 'changed, not sent')
    const other = device(theirs, 'them', laptop.bases)
    other.docs.set('a', laptop.docs.get('a')!)
    await other.sync()
    expect(theirs.rows.size).toBe(0)
  })
})

describe('Contents', () => {
  it('reads the same whatever the order of the keys', () => {
    expect(canonical({ b: 1, a: [{ d: undefined, c: 2 }] })).toBe(canonical({ a: [{ c: 2 }], b: 1 }))
  })

  it('sends a picture inside a project once, and puts it back', async () => {
    const picture = `data:image/png;base64,${'A'.repeat(30_000)}`
    const { json, files } = await liftInline(JSON.stringify({ one: picture, two: picture, small: 'data:image/png;base64,AAAA' }))
    expect(json.length).toBeLessThan(400)
    expect(files.size).toBe(1)
    const cloud = account(); const laptop = device(cloud); const phone = device(cloud)
    laptop.save('a', 'x', { title: picture }); await laptop.sync()
    laptop.save('a', 'y'); await laptop.sync()
    expect(cloud.state.uploads).toBe(1)
    await phone.sync()
    expect(phone.docs.get('a')?.title).toBe(picture)
  })

  it('clears files of long deleted projects, not ones still used', async () => {
    const cloud = account(); const laptop = device(cloud)
    laptop.files.set('shared', new Blob(['1'])); laptop.files.set('own', new Blob(['2']))
    laptop.save('a', 'x', { pictures: ['shared', 'own'] }); laptop.save('b', 'y', { pictures: ['shared'] })
    await laptop.sync(); laptop.remove('a'); await laptop.sync()
    cloud.rows.get('flyer:a')!.changedAt = '2020-01-01T00:00:00.000Z'
    await device(cloud).sync()
    expect([...cloud.files.keys()]).toEqual(['shared'])
  })
})

describe('Taking a project off a device', () => {
  it('is never remembered as a delete', async () => {
    const { quietly, wasDeleted } = await import('./deletions')
    quietly(() => noteDeleted('flyer', 'a'))
    expect(wasDeleted('flyer:a')).toBe(false)
    noteDeleted('flyer', 'a')
    expect(wasDeleted('flyer:a')).toBe(true)
  })
})
