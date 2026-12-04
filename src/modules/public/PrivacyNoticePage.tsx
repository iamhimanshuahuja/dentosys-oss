/* Public privacy notice for one clinic: dentosys.in/privacy/<clinic-slug>. No login; data from privacy_notice (migration 0029). */
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { db } from '@/data'
import { PrivacyNoticeBody, type PrivacyCfg } from '@/components/PrivacyNotice'
import { Logo } from '@/components/ui/Logo'

interface Notice { org: { name: string; slug: string; logo_url?: string | null }; clinic: { name: string; phone?: string | null; address?: string | null; city?: string | null } | null; privacy: PrivacyCfg }

export default function PrivacyNoticePage() {
  const { slug = '' } = useParams()
  const [n, setN] = useState<Notice | null | undefined>(undefined)
  useEffect(() => {
    db.fn.call<Notice | null>('privacy_notice', { p_slug: slug }).then((r) => { setN(r ?? null); if (r) document.title = `Privacy notice · ${r.org.name}` }).catch(() => setN(null))
  }, [slug])
  return (
    <div className="min-h-dvh px-4 py-10">
      <div className="app-backdrop" />
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center gap-3">
          {n?.org.logo_url ? <img src={n.org.logo_url} alt="" className="size-10 rounded-xl object-cover" /> : <span className="grid size-10 place-items-center rounded-xl bg-accent text-accent-ink"><ShieldCheck className="size-5" /></span>}
          <div className="min-w-0"><div className="truncate font-medium">{n?.org.name ?? ' '}</div><div className="truncate text-xs text-muted">{[n?.clinic?.address, n?.clinic?.city].filter(Boolean).join(', ')}</div></div>
        </div>
        <div className="card p-6 sm:p-8">
          {n === undefined ? <div className="shimmer h-64 rounded-xl" /> : n === null ? <p className="text-muted">This clinic was not found.</p> : (
            <>
              <h1 className="mb-4 text-2xl font-medium tracking-tight">Privacy notice</h1>
              <PrivacyNoticeBody clinic={n.org.name} phone={n.clinic?.phone} cfg={n.privacy ?? {}} />
            </>
          )}
        </div>
        <div className="mt-6 flex justify-center opacity-70"><a href="/" aria-label="DentoSys"><Logo tag={false} /></a></div>
      </div>
    </div>
  )
}
