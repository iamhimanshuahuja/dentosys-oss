import { useEffect, useState } from 'react'
import { onBusy } from '@/data'

/** Thin accent bar at the very top while any save/update/delete is in flight. */
export function WriteProgress() {
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    const off = onBusy((n) => { clearTimeout(t); if (n > 0) setBusy(true); else t = setTimeout(() => setBusy(false), 250) })
    return () => { clearTimeout(t); off() }
  }, [])
  return (
    <div aria-hidden className="no-print pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px] overflow-hidden">
      <div className={`h-full bg-accent transition-opacity duration-200 ${busy ? 'opacity-100' : 'opacity-0'}`} style={{ animation: busy ? 'ds-progress 1.1s ease-in-out infinite' : undefined, transformOrigin: '0 50%' }} />
    </div>
  )
}
