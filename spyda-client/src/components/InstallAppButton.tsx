import { useEffect, useState } from 'react'
import { Download } from './ui/icons'
import { INSTALL_COMPLETED_EVENT } from '../lib/pwa-install'
import { isStandalone, openInstallCard } from './InstallCard'

/** The sidebar's "Install app" button: brings up the install card (components/InstallCard). */
export default function InstallAppButton() {
  const [installed, setInstalled] = useState(isStandalone())

  useEffect(() => {
    const onInstalled = () => setInstalled(true)
    window.addEventListener(INSTALL_COMPLETED_EVENT, onInstalled)
    return () => window.removeEventListener(INSTALL_COMPLETED_EVENT, onInstalled)
  }, [])

  if (installed) return null

  return (
    <button
      type="button"
      onClick={openInstallCard}
      className="group flex w-full items-center gap-2.5 rounded-[6px] border border-primary/25 bg-primary/[0.08] px-2.5 py-[7px] text-primary transition-colors hover:bg-primary/[0.14]"
    >
      <Download className="h-[16px] w-[16px]" strokeWidth={1.5} />
      <span className="text-[13px] font-medium tracking-wide">Install app</span>
    </button>
  )
}
