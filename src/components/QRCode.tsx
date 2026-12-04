import { useEffect, useState } from 'react'
import QR from 'qrcode'
import { Copy, Download, Printer, QrCode } from 'lucide-react'
import { toast } from 'sonner'
import { Button, Card, CardHeader } from './ui/core'

export function useQR(value: string, size = 512) {
  const [url, setUrl] = useState('')
  useEffect(() => { void QR.toDataURL(value, { width: size, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#111511', light: '#ffffff' } }).then(setUrl) }, [value, size])
  return url
}

export function QRImage({ value, size = 160, className }: { value: string; size?: number; className?: string }) {
  const url = useQR(value, size * 2)
  return url ? <img src={url} alt={`QR code for ${value}`} width={size} height={size} className={className ?? 'rounded-xl bg-white p-1.5'} /> : <div className="shimmer rounded-xl" style={{ width: size, height: size }} />
}

/** Shareable link + QR card with copy / download / print-poster actions. */
export function QRShareCard({ title, subtitle, url, filename, posterTitle, posterSubtitle }: { title: string; subtitle?: string; url: string; filename: string; posterTitle: string; posterSubtitle?: string }) {
  const png = useQR(url, 1024)
  const printPoster = () => {
    const w = window.open('', '_blank', 'width=720,height=960'); if (!w) return
    w.document.write(`<!doctype html><html><head><title>${posterTitle}</title><style>body{font-family:system-ui,sans-serif;text-align:center;padding:48px;color:#111}h1{font-size:40px;margin:0 0 8px}p{font-size:20px;color:#444;margin:0 0 32px}img{width:420px;height:420px}.u{margin-top:24px;font-size:16px;color:#666;word-break:break-all}.b{margin-top:40px;font-size:13px;color:#999}</style></head><body><h1>${posterTitle}</h1><p>${posterSubtitle ?? 'Scan with your phone camera'}</p><img src="${png}"/><div class="u">${url}</div><div class="b">Powered by DentoSys</div><script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`)
    w.document.close()
  }
  return (
    <Card className="pb-5">
      <CardHeader title={<span className="flex items-center gap-2"><QrCode className="size-4 text-accent-text" />{title}</span>} subtitle={subtitle} />
      <div className="flex flex-wrap items-center gap-5 px-5 pt-4">
        <QRImage value={url} size={132} />
        <div className="min-w-0 flex-1 space-y-3">
          <div className="field truncate font-mono text-xs">{url}</div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={<Copy className="size-3.5" />} onClick={() => void navigator.clipboard.writeText(url).then(() => toast.success('Link copied'))}>Copy link</Button>
            <a href={png} download={`${filename}.png`}><Button size="sm" icon={<Download className="size-3.5" />}>Download QR</Button></a>
            <Button size="sm" variant="primary" icon={<Printer className="size-3.5" />} onClick={printPoster}>Print poster</Button>
          </div>
        </div>
      </div>
    </Card>
  )
}
