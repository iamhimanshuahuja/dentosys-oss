import { Fragment, type ReactNode } from 'react'
import { FileText } from 'lucide-react'
import { cn } from '@/lib/utils'

/** The footer the server adds to every message to a patient (app.dispatch / attachment_prepare), shown so staff see what the patient gets. */
export const automatedNotice = (clinicName?: string | null, clinicPhone?: string | null) =>
  `— This is an automated message from ${clinicName || 'your clinic'}. Please do not reply to or call this number.${clinicPhone ? ` For appointments, call the clinic on ${clinicPhone} only.` : ' For appointments, contact the clinic directly.'}`

/** WhatsApp-style *bold* and _italic_ in plain text. */
function format(text: string): ReactNode[] {
  return text.split(/(\*[^*\n]+\*|_[^_\n]+_)/g).map((part, i) => {
    if (/^\*[^*\n]+\*$/.test(part)) return <b key={i}>{part.slice(1, -1)}</b>
    if (/^_[^_\n]+_$/.test(part)) return <i key={i}>{part.slice(1, -1)}</i>
    return <Fragment key={i}>{part}</Fragment>
  })
}

/** How a message will look on the patient's phone: optional image on top, text under it, notice in small print. */
export function WhatsAppPreview({ body, image, file, notice, className }: { body: string; image?: string | null; file?: string | null; notice?: string | null; className?: string }) {
  const empty = !body.trim() && !image && !file
  return (
    <div className={cn('rounded-2xl bg-[rgb(var(--line)/0.05)] p-3', className)} aria-label="Message preview">
      <div className="mb-2 text-[11px] text-muted">Preview, as the patient sees it</div>
      <div className="ml-auto max-w-[19rem] overflow-hidden rounded-2xl rounded-tr-sm bg-[rgb(var(--accent)/0.16)] text-sm shadow-sm">
        {image && <img src={image} alt="" className="max-h-64 w-full object-cover" />}
        {file && <div className="m-1.5 flex items-center gap-2 rounded-xl bg-[rgb(var(--line)/0.08)] px-3 py-2 text-xs"><FileText className="size-5 shrink-0 text-muted" /><span className="min-w-0 truncate">{file}</span></div>}
        <div className="px-3 py-2">
          {empty ? <span className="text-muted">Your message appears here</span> : <div className="whitespace-pre-wrap break-words">{format(body)}</div>}
          {notice && <div className="mt-2 whitespace-pre-wrap break-words border-t hairline pt-1.5 text-[11px] text-muted">{notice}</div>}
          <div className="mt-1 text-right text-[10px] text-muted">now</div>
        </div>
      </div>
    </div>
  )
}
