/** Downscale an image file to a compact data URL (logo / signature stored with the record). */
export async function fileToDataUrl(file: File, max = 600, type: 'image/png' | 'image/jpeg' = 'image/png'): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
    const s = Math.min(1, max / Math.max(img.width, img.height))
    const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL(type, 0.9)
  } finally { URL.revokeObjectURL(url) }
}

/** Crop transparent / white margins so signatures sit nicely on the page. */
export function trimCanvas(src: HTMLCanvasElement): string {
  const ctx = src.getContext('2d')!
  const { width: w, height: h } = src
  const d = ctx.getImageData(0, 0, w, h).data
  let x0 = w, y0 = h, x1 = 0, y1 = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    if (d[i + 3] > 10 && !(d[i] > 245 && d[i + 1] > 245 && d[i + 2] > 245)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  }
  if (x1 <= x0 || y1 <= y0) return ''
  const pad = 8
  const out = document.createElement('canvas'); out.width = x1 - x0 + pad * 2; out.height = y1 - y0 + pad * 2
  out.getContext('2d')!.drawImage(src, x0 - pad, y0 - pad, out.width, out.height, 0, 0, out.width, out.height)
  return out.toDataURL('image/png')
}
