import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import ShapesPanel from './ShapesPanel'
import { flyerPicture, glowPicture, iconPicture, minePicture, shapePicture } from '../../lib/element-picture'
import { listMyElements, removeMyElement, type MyElement } from '../../lib/my-elements'

/**
 * Elements and the Browser for the studios outside the canvas. Whatever is
 * picked arrives as a picture with a clear background.
 */
export default function StudioElements({ onPicture, onClose }: { onPicture: (file: File) => void | Promise<void>; onClose: () => void }) {
  const [mine, setMine] = useState<MyElement[]>([])
  const [result, setResult] = useState<{ text: string; bad?: boolean } | null>(null)
  useEffect(() => { void listMyElements().then(setMine) }, [])
  const make = useCallback((work: Promise<File>) => {
    setResult(null)
    work.then(async file => { await onPicture(file); setResult({ text: `${file.name.replace(/\.[a-z]+$/, '')} added.` }) })
      .catch((caught: unknown) => setResult({ bad: true, text: caught instanceof Error ? caught.message : 'That element could not be added.' }))
  }, [onPicture])
  return createPortal(
    <ShapesPanel
      floating
      result={result}
      onInsert={(item, color) => make(shapePicture(item, color))}
      onInsertElement={element => make(flyerPicture(element))}
      onInsertIcon={(icon, color) => make(iconPicture(icon, color))}
      onInsertGlow={(colors, name) => make(glowPicture(colors, name))}
      myElements={mine}
      onInsertMine={element => make(minePicture(element))}
      onRemoveMine={element => { void removeMyElement(element.id).then(listMyElements).then(setMine) }}
      onPicture={onPicture}
      onClose={onClose}
    />,
    document.body,
  )
}
