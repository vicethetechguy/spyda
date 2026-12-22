import type { StudioDoc } from './model'

/** A document still as it came from makeDoc: Spyda should plan the whole thing rather than edit. */
export function isStarterDoc(doc: StudioDoc) {
  const starter = new Set(['Your book title', 'Your presentation', 'by Your Name', 'A short line about what is inside', 'Chapter 1', 'Your first point', 'Click to write'])
  const texts = doc.pages.flatMap(page => page.elements.filter(element => element.type === 'text').map(element => element.text.trim()))
  const media = doc.pages.some(page => page.elements.some(element => element.type !== 'text' && element.type !== 'shape'))
  return !media && doc.pages.length <= 2 && texts.every(text => !text || starter.has(text) || text.startsWith('Start writing your story') || text.startsWith('Add text, pictures'))
}
