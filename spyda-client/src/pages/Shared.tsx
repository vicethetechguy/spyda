import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import SpydaSplash from '../components/SpydaSplash'
import { canvasModePath } from '../lib/canvas-launch'
import { addToGallery } from '../lib/gallery'
import { collectShared, keepSharedLink } from '../lib/grab'

/** Something shared to Spyda from another app: keep it, then open the design with the Browser showing it. */
export default function Shared() {
  const navigate = useNavigate()
  // What was shared can be collected only once, however often the effect runs.
  const work = useRef<Promise<void> | null>(null)
  useEffect(() => {
    let active = true
    work.current ??= collectShared().then(async ({ files, link }) => {
      if (files.length) await addToGallery(files)
      if (link) keepSharedLink(link)
    }).catch(() => undefined)
    void work.current.then(() => {
      if (active) navigate(`${canvasModePath()}?browser=1`, { replace: true })
    })
    return () => { active = false }
  }, [navigate])
  return <SpydaSplash message="Bringing it into Spyda" />
}
