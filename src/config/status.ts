import type { BadgeTone } from '@/components/ui/core'

export const APPT_STATUS: Record<string, { label: string; tone: BadgeTone; color: string }> = {
  requested: { label: 'Requested', tone: 'violet', color: '#B9A3F7' },
  scheduled: { label: 'Scheduled', tone: 'neutral', color: '#9AA39C' },
  confirmed: { label: 'Confirmed', tone: 'sky', color: '#8DB0E3' },
  checked_in: { label: 'Checked in', tone: 'cream', color: '#E9D8A6' },
  in_progress: { label: 'In chair', tone: 'accent', color: '#D2F26B' },
  completed: { label: 'Completed', tone: 'mint', color: '#7FE3C3' },
  cancelled: { label: 'Cancelled', tone: 'neutral', color: '#6B726D' },
  no_show: { label: 'No-show', tone: 'rose', color: '#F4848C' },
}

export const INVOICE_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  draft: { label: 'Draft', tone: 'neutral' }, issued: { label: 'Unpaid', tone: 'clay' }, partial: { label: 'Partly paid', tone: 'cream' },
  paid: { label: 'Paid', tone: 'mint' }, void: { label: 'Void', tone: 'neutral' },
}

export const PLAN_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  draft: { label: 'Draft', tone: 'neutral' }, proposed: { label: 'Proposed', tone: 'violet' }, accepted: { label: 'Accepted', tone: 'sky' },
  in_progress: { label: 'In progress', tone: 'accent' }, completed: { label: 'Completed', tone: 'mint' }, declined: { label: 'Declined', tone: 'rose' },
}

export const LAB_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  draft: { label: 'Draft', tone: 'neutral' }, sent: { label: 'Sent', tone: 'sky' }, in_progress: { label: 'At lab', tone: 'violet' },
  received: { label: 'Received', tone: 'cream' }, fitted: { label: 'Fitted', tone: 'mint' }, remake: { label: 'Remake', tone: 'rose' },
}

export const PAY_METHODS: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank transfer', cheque: 'Cheque', wallet: 'Wallet', insurance: 'Insurance', online: 'Online' }
