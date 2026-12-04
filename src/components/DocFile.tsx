/* A patient file (X-ray, photo, report) shown from a fresh signed link. Used by the clinic's Documents tab and the patient portal. */
import { FileImage, FileText } from 'lucide-react'
import { useFileUrl } from '@/lib/files'

const isPdf = (name: string, url: string) => /\.pdf$/i.test(name) || url.startsWith('data:application/pdf')
const isImage = (name: string, url: string) => url.startsWith('data:image') || /\.(png|jpe?g|webp|gif|heic)$/i.test(name) || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url)

export function DocThumb({ name, url, className = '' }: { name: string; url: string; className?: string }) {
  const src = useFileUrl(isImage(name, url) ? url : null)
  if (isImage(name, url)) return src ? <img src={src} alt={name} loading="lazy" className={`size-full object-cover ${className}`} /> : <div className="size-full animate-pulse bg-[rgb(var(--line)/0.06)]" />
  return isPdf(name, url) ? <FileText className="m-auto size-10 text-muted" /> : <FileImage className="m-auto size-10 text-muted" />
}

export function DocView({ name, url }: { name: string; url: string }) {
  const src = useFileUrl(url)
  if (!src) return <div className="h-[50vh] animate-pulse rounded-xl bg-[rgb(var(--line)/0.06)]" />
  if (isPdf(name, url)) return <iframe title={name} src={src} className="h-[70vh] w-full rounded-xl" />
  if (isImage(name, url)) return <img src={src} alt={name} className="mx-auto max-h-[70vh] rounded-xl" />
  return <a href={src} target="_blank" rel="noreferrer" className="text-accent-text hover:underline">Open {name}</a>
}
