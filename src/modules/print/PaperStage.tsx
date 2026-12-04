import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Centers the A4 sheet and scales it down to fit narrow screens (print is always 1:1). */
export function PaperStage({ toolbar, children }: { toolbar: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [h, setH] = useState<number>()
  useEffect(() => {
    const el = ref.current; if (!el) return
    const mm = 96 / 25.4
    const fit = () => {
      const avail = (stage.current?.clientWidth ?? window.innerWidth) - 24
      const s = Math.min(1, avail / (210 * mm))
      setScale(s); setH(el.firstElementChild ? (el.firstElementChild as HTMLElement).offsetHeight * s : undefined)
    }
    fit()
    const ro = new ResizeObserver(fit); ro.observe(el); if (el.firstElementChild) ro.observe(el.firstElementChild)
    window.addEventListener('resize', fit)
    return () => { ro.disconnect(); window.removeEventListener('resize', fit) }
  }, [])
  return (
    <div className="paper-stage" ref={stage}>
      <div className="no-print sticky top-0 z-50 border-b hairline bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-[210mm] flex-wrap items-center gap-2 px-3 py-2.5">{toolbar}</div>
      </div>
      <div className="paper-holder" style={{ height: h }}>
        <div ref={ref} className="paper-scale" style={{ transform: `translateX(-50%) scale(${scale})` }}>{children}</div>
      </div>
    </div>
  )
}

/** Wait for images (logo, signature, QR) before opening the print dialog. */
export async function printWhenReady() {
  await new Promise((r) => setTimeout(r, 150))
  const imgs = [...document.querySelectorAll<HTMLImageElement>('.a4 img')]
  await Promise.all(imgs.map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = i.onerror = () => r(null) }))))
  if ('fonts' in document) await (document as Document & { fonts: { ready: Promise<unknown> } }).fonts.ready
  window.print()
}
