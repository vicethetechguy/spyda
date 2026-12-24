import { getProject, onChange } from '@theatre/core'

const project = getProject('Spyda Flyer Animator', {
  state: { definitionVersion: '0.4.0', sheetsById: {}, revisionHistory: [] },
})
export const playbackReady = project.ready

// A normalized sheet keeps variable-length projects within Theatre's default sequence.
// Export samples absolute frame times independently of the browser playback clock.
export function playSequence(start, seconds, loop, seek, finish) {
  const sequence = project.sheet('Preview').sequence
  sequence.pause()
  sequence.position = start / seconds
  let active = true
  const unsubscribe = onChange(sequence.pointer.position, position => {
    if (active) seek(Math.min(1, position) * seconds)
  })
  sequence.play({ range: [0, 1], rate: 1 / seconds, iterationCount: loop ? Infinity : 1 })
    .then(completed => { if (active) finish(completed ? undefined : new Error("Playback interrupted. Try playing again.")) })
    .catch(error => { if (active) finish(error) })
  return () => {
    active = false
    unsubscribe()
    sequence.pause()
  }
}
