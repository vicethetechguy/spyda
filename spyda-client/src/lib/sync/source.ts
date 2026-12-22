/** Where a file this device does not have can come from: the person's account, while signed in (set in ./index). */
type Source = (name: string) => Promise<Blob | null>
let source: Source | null = null
const asking = new Map<string, Promise<Blob | null>>()

export function setFileSource(next: Source | null) { source = next; asking.clear() }

/** The file from the account, or null. Several screens asking at once share one download. */
export function fetchFromAccount(name: string): Promise<Blob | null> {
  if (!source) return Promise.resolve(null)
  let work = asking.get(name)
  if (!work) {
    work = source(name).finally(() => asking.delete(name))
    asking.set(name, work)
  }
  return work
}
