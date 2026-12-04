import { useEffect, useRef, useState } from 'react'
import { Eraser, PenLine, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/core'
import { fileToDataUrl, trimCanvas } from '@/lib/image'

/** Draw with finger/stylus/mouse, or upload a scanned signature. Emits a trimmed PNG data URL. */
/** live: emit after every stroke (no "Use this signature" step), for a patient signing on the clinic's screen. */
export function SignaturePad({ value, onChange, live, hint }: { value?: string | null; onChange: (dataUrl: string | null) => void; live?: boolean; hint?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [drawing, setDrawing] = useState(!value || !!live)
  const [dirty, setDirty] = useState(false)
  const last = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const c = ref.current; if (!c || !drawing) return
    const r = c.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1
    c.width = r.width * dpr; c.height = r.height * dpr
    const ctx = c.getContext('2d')!; ctx.scale(dpr, dpr); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0d2a6b'
  }, [drawing])

  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  const down = (e: React.PointerEvent) => { ref.current!.setPointerCapture(e.pointerId); last.current = pos(e) }
  const move = (e: React.PointerEvent) => {
    if (!last.current) return
    const p = pos(e); const ctx = ref.current!.getContext('2d')!
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last.current = p; setDirty(true)
  }
  const up = () => { const was = !!last.current; last.current = null; if (live && was && ref.current) onChange(trimCanvas(ref.current) || null) }
  const clear = () => { const c = ref.current; c?.getContext('2d')!.clearRect(0, 0, c.width, c.height); setDirty(false); if (live) onChange(null) }
  const save = () => { const url = trimCanvas(ref.current!); if (!url) return toast.error('Draw your signature first'); onChange(url); setDrawing(false); setDirty(false) }
  const upload = async (f?: File) => { if (!f) return; onChange(await fileToDataUrl(f, 600)); setDrawing(false) }

  return (
    <div className="space-y-2">
      {drawing ? (
        <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up}
          className="h-36 w-full touch-none rounded-2xl border border-dashed hairline bg-white" aria-label="Signature drawing area" />
      ) : (
        <div className="grid h-36 place-items-center rounded-2xl border hairline bg-white">{value ? <img src={value} alt="Your signature" className="max-h-28 max-w-[85%] object-contain" /> : <span className="text-sm text-black/40">No signature yet</span>}</div>
      )}
      <div className="flex flex-wrap gap-2">
        {drawing ? <>
          {!live && <Button size="sm" variant="primary" icon={<PenLine className="size-4" />} onClick={save} disabled={!dirty}>Use this signature</Button>}
          <Button size="sm" variant="ghost" icon={<Eraser className="size-4" />} onClick={clear}>Clear</Button>
          {value && <Button size="sm" variant="ghost" onClick={() => setDrawing(false)}>Cancel</Button>}
        </> : <>
          <Button size="sm" icon={<PenLine className="size-4" />} onClick={() => setDrawing(true)}>{value ? 'Redraw' : 'Draw'}</Button>
          {value && <Button size="sm" variant="ghost" className="text-rose" onClick={() => onChange(null)}>Remove</Button>}
        </>}
        {!live && <label className="cursor-pointer"><input type="file" accept="image/*" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} /><span className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm text-ink-2 hover:text-ink"><Upload className="size-4" />Upload image</span></label>}
      </div>
      <p className="text-xs text-muted">{hint ?? 'Sign on a white background. It prints on your prescriptions and invoices.'}</p>
    </div>
  )
}
