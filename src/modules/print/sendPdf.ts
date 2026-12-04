/* Turn a prescription, invoice or estimate into a PDF in the browser and send it on WhatsApp as an attachment (no link).
   The PDF is built here and handed straight to the send-attachment Edge Function; it is never uploaded or kept anywhere. */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Invoice, Prescription } from '@/data/types'
import { sendAttachment } from '@/lib/attachment'
import type { DocBundle } from './Documents'

/** Render the A4 document off-screen and return it as a PDF (A4 pages, JPEG-compressed). Heavy libraries load only on first use. */
export async function bundleToPdf(b: DocBundle): Promise<Blob> {
  const [{ DocumentView }, { default: html2canvas }, { jsPDF }] = await Promise.all([import('./Documents'), import('html2canvas-pro'), import('jspdf')])
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;pointer-events:none'
  document.body.appendChild(host)
  const root = createRoot(host)
  try {
    root.render(createElement(DocumentView, { b }))
    await new Promise((r) => setTimeout(r, 200))
    const sheet = host.querySelector<HTMLElement>('.a4')
    if (!sheet) throw new Error('Could not draw the document')
    sheet.style.boxShadow = 'none'
    await Promise.all([...sheet.querySelectorAll('img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = () => r(null) }))))
    if ('fonts' in document) await (document as Document & { fonts: { ready: Promise<unknown> } }).fonts.ready
    return await sheetToPdf(sheet, html2canvas, jsPDF)
  } finally { root.unmount(); host.remove() }
}

type H2C = typeof import('html2canvas-pro').default
type JsPDF = typeof import('jspdf').jsPDF
async function sheetToPdf(sheet: HTMLElement, html2canvas: H2C, jsPDF: JsPDF): Promise<Blob> {
  const canvas = await html2canvas(sheet, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false })
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const pageH = Math.floor((canvas.width * 297) / 210)          // one A4 page, in canvas pixels
  // The sheet is at least one A4 page; a few pixels over from rounding must not become a blank second page.
  const pages = Math.max(1, Math.ceil((canvas.height - pageH * 0.02) / pageH))
  for (let page = 0; page < pages; page++) {
    const y = page * pageH
    const h = Math.min(pageH, canvas.height - y)
    const slice = document.createElement('canvas'); slice.width = canvas.width; slice.height = h
    const ctx = slice.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, slice.width, h)
    ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h)
    if (page > 0) pdf.addPage()
    pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, (h * 210) / canvas.width)
  }
  return pdf.output('blob')
}

/** Any on-screen sheet (e.g. the treatment estimate) → A4 PDF, drawn on a light background whatever the app theme. */
export async function elementToPdf(el: HTMLElement): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')])
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.className = 'pdf-light'
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;min-height:297mm;padding:12mm;background:#fff;color:#111;pointer-events:none'
  const copy = el.cloneNode(true) as HTMLElement
  copy.style.border = 'none'; copy.style.boxShadow = 'none'
  host.appendChild(copy); document.body.appendChild(host)
  try {
    if ('fonts' in document) await (document as Document & { fonts: { ready: Promise<unknown> } }).fonts.ready
    return await sheetToPdf(host, html2canvas, jsPDF)
  } finally { host.remove() }
}

/** Send a ready PDF to the patient on WhatsApp as a file. Shows its own toasts (pass the loading toast id). */
async function sendPdfFile(id: string | number, args: { patient_id: string; caption: string; kind: string; file: Blob; file_name: string; label: string }) {
  toast.loading('Sending on WhatsApp…', { id })
  const status = await sendAttachment({ patient_id: args.patient_id, caption: args.caption, kind: args.kind, file: args.file, mime: 'application/pdf', file_name: args.file_name })
  if (status === 'queued') toast.message('Message logged', { id, description: 'Sending is off or no provider is connected, so nothing was sent. Check Settings → Messaging API.' })
  else if (status === 'opted_out') toast.message('Not sent', { id, description: 'This patient has opted out of messages.' })
  else toast.success(`${args.label} sent on WhatsApp as a PDF`, { id })
}

/** Build the invoice PDF and send it to the patient as a WhatsApp attachment. */
export async function sendInvoicePdf(args: { invoiceId: string; patient: { id: string; first_name?: string | null }; caption: string }) {
  const id = toast.loading('Preparing the invoice PDF…')
  try {
    const row = (await db.table('invoices').get(args.invoiceId)) as Invoice | null
    if (!row) throw new Error('Invoice not found')
    const bundle = await db.fn.call<DocBundle>('public_document', { kind: 'invoice', token: row.share_token ?? row.id })
    if (!bundle) throw new Error('Invoice not found')
    const file = await bundleToPdf(bundle)
    await sendPdfFile(id, { patient_id: args.patient.id, caption: args.caption, kind: 'invoice', file, file_name: `Invoice ${row.number} - ${args.patient.first_name ?? 'Patient'}.pdf`, label: 'Invoice' })
  } catch (e) { toast.error((e as Error).message, { id }) }
}

/** Turn the on-screen estimate into a PDF and send it as a WhatsApp attachment. */
export async function sendEstimatePdf(args: { el: HTMLElement; patient: { id: string; first_name?: string | null }; caption: string; title: string }) {
  const id = toast.loading('Preparing the estimate PDF…')
  try {
    const file = await elementToPdf(args.el)
    await sendPdfFile(id, { patient_id: args.patient.id, caption: args.caption, kind: 'estimate', file, file_name: `Estimate - ${args.title} - ${args.patient.first_name ?? 'Patient'}.pdf`, label: 'Estimate' })
  } catch (e) { toast.error((e as Error).message, { id }) }
}

/** WhatsApp caption for a prescription sent as a file: no link. */
export function rxCaption(o: { patient?: string | null; from?: string | null; clinic?: string | null; followUp?: string | null; extra?: string }) {
  return `Hi ${o.patient ?? ''}, your prescription from ${o.from || o.clinic} is attached.${o.followUp ? `\nNext visit: ${o.followUp}` : ''}\n\nGet well soon 🙏 — ${o.clinic}${o.extra ?? ''}`
}

/** Build the prescription PDF and send it to the patient as a WhatsApp attachment. Shows its own toasts. */
export async function sendRxPdf(args: { rxId: string; patient: { id: string; first_name?: string | null }; caption: string }) {
  const id = toast.loading('Preparing the prescription PDF…')
  try {
    const row = (await db.table('prescriptions').get(args.rxId)) as Prescription | null
    if (!row) throw new Error('Prescription not found')
    const bundle = await db.fn.call<DocBundle>('public_document', { kind: 'rx', token: row.share_token ?? row.id })
    if (!bundle) throw new Error('Prescription not found')
    const file = await bundleToPdf(bundle)
    toast.loading('Sending on WhatsApp…', { id })
    const status = await sendAttachment({ patient_id: args.patient.id, caption: args.caption, kind: 'prescription', file, mime: 'application/pdf',
      file_name: `Prescription - ${args.patient.first_name ?? 'Patient'} - ${(row.created_at ?? '').slice(0, 10) || 'today'}.pdf` })
    if (status === 'queued') toast.message('Message logged', { id, description: 'Sending is off or no provider is connected, so nothing was sent. Check Settings → Messaging API.' })
    else if (status === 'opted_out') toast.message('Not sent', { id, description: 'This patient has opted out of messages.' })
    else toast.success('Prescription sent on WhatsApp as a PDF', { id })
  } catch (e) { toast.error((e as Error).message, { id }) }
}
