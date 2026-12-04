/* Patient files live in a private bucket. Rows keep either the storage path or a signed link that expires after an hour,
   so a viewer asks for a fresh link each time it shows a file. */
import { useEffect, useState } from 'react'
import { db } from '@/data'

export async function freshFileUrl(stored: string): Promise<string> {
  if (!stored || stored.startsWith('data:') || stored.startsWith('blob:')) return stored
  const m = stored.match(/\/object\/sign\/([^/]+)\/([^?]+)/)
  if (m) return (await db.storage.getUrl(m[1], decodeURIComponent(m[2]))) || stored
  if (!/^https?:/i.test(stored)) return (await db.storage.getUrl('patient-files', stored)) || stored
  return stored
}

export function useFileUrl(stored: string | null | undefined) {
  const [url, setUrl] = useState<string>('')
  useEffect(() => {
    let live = true
    if (!stored) { setUrl(''); return }
    void freshFileUrl(stored).then((u) => { if (live) setUrl(u) }).catch(() => { if (live) setUrl(stored) })
    return () => { live = false }
  }, [stored])
  return url
}
