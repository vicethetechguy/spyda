// Keep Theatre Core's global Object.entries augmentation out of other editors.
export const playbackReady: Promise<void>
export function playSequence(start: number, seconds: number, loop: boolean,
  seek: (time: number) => void, finish: (error?: unknown) => void): () => void
