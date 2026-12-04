/* Entity definitions — each one generates a complete list + search + filters + form + export screen. */
import { Beaker, Boxes, FileSignature, Megaphone, Pill, Stethoscope, Truck, Wallet, Armchair, CalendarClock, Building2, MessageSquareText } from 'lucide-react'
import { differenceInDays, parseISO } from 'date-fns'
import type { EntityDef } from '@/components/crud/types'
import { opts } from './fields'
import { TREATMENT_CATEGORIES } from './dental'
import { Badge, Progress } from '@/components/ui/core'
import { LAB_STATUS, PAY_METHODS } from './status'
import { fmtDate, fullName, money } from '@/lib/utils'
import { isoDate } from '@/lib/utils'

type R = Record<string, unknown>
const payOpts = opts(...Object.entries(PAY_METHODS).map(([k, v]) => [k, v] as [string, string]))

export const treatmentsEntity: EntityDef = {
  table: 'treatments', title: 'Treatments', singular: 'Treatment', icon: <Stethoscope />, permission: 'masters.manage',
  subtitle: 'Your price list. Used in treatment plans, estimates and invoices.',
  searchColumns: ['name', 'code', 'category'], order: [{ column: 'category' }, { column: 'name' }],
  quickFilters: [{ label: 'All', filters: [] }, ...['Endodontics', 'Prosthodontics', 'Orthodontics', 'Oral surgery', 'Cosmetic'].map((c) => ({ label: c, filters: [{ column: 'category', op: 'eq' as const, value: c }] }))],
  columns: [
    { key: 'code', label: 'Code', mobile: 'subtitle', className: 'font-mono text-xs text-muted' },
    { key: 'name', label: 'Treatment', mobile: 'title', className: 'font-medium' },
    { key: 'category', label: 'Category' },
    { key: 'duration', label: 'Duration', render: (r) => `${r.duration} min` },
    { key: 'per_tooth', label: 'Per tooth' },
    { key: 'price', label: 'Price', align: 'right', mobile: 'meta' },
    { key: 'is_active', label: 'Active' },
  ],
  fields: [
    { key: 'name', label: 'Name', type: 'text', required: true, span: 2 },
    { key: 'code', label: 'Code', type: 'text', required: true },
    { key: 'category', label: 'Category', type: 'select', options: opts(...TREATMENT_CATEGORIES), required: true, default: 'Restorative' },
    { key: 'price', label: 'Price', type: 'money', required: true, default: 0 },
    { key: 'duration', label: 'Duration (min)', type: 'number', default: 30 },
    { key: 'tax_rate', label: 'Tax rate', type: 'percent', default: 0 },
    { key: 'per_tooth', label: 'Charged per tooth', type: 'toggle', default: true },
    { key: 'is_active', label: 'Active', type: 'toggle', default: true },
  ],
}

export const medicinesEntity: EntityDef = {
  table: 'medicines', title: 'Medicines', singular: 'Medicine', icon: <Pill />, permission: 'masters.manage',
  subtitle: 'Medicine master with default dosing — doctors pick from here while writing Rx.',
  searchColumns: ['name', 'generic'], order: [{ column: 'is_favourite', ascending: false }, { column: 'name' }],
  columns: [
    { key: 'name', label: 'Medicine', mobile: 'title', className: 'font-medium', render: (r) => <span>{r.is_favourite ? '★ ' : ''}{String(r.name)} <span className="text-muted">{String(r.strength ?? '')}</span></span> },
    { key: 'generic', label: 'Generic', mobile: 'subtitle', className: 'text-ink-2' },
    { key: 'form', label: 'Form', render: (r) => <Badge>{String(r.form)}</Badge> },
    { key: 'default_frequency', label: 'Frequency', mobile: 'meta' },
    { key: 'default_duration', label: 'Duration' },
    { key: 'contraindications', label: 'Alerts on', render: (r) => ((r.contraindications as string[]) ?? []).length ? <span className="text-xs text-clay">{(r.contraindications as string[]).join(', ')}</span> : <span className="text-muted">—</span> },
  ],
  fields: [
    { key: 'name', label: 'Brand name', type: 'text', required: true },
    { key: 'strength', label: 'Strength', type: 'text', placeholder: '500 mg' },
    { key: 'generic', label: 'Generic / composition', type: 'text', span: 2 },
    { key: 'form', label: 'Form', type: 'select', options: opts('tablet', 'capsule', 'syrup', 'gel', 'mouthwash', 'injection', 'ointment', 'drops', 'other'), default: 'tablet', required: true },
    { key: 'default_dose', label: 'Default dose', type: 'text', placeholder: '1 tab' },
    { key: 'default_frequency', label: 'Default frequency', type: 'text', placeholder: 'BD (1-0-1)' },
    { key: 'default_duration', label: 'Default duration', type: 'text', placeholder: '5 days' },
    { key: 'instructions', label: 'Instructions', type: 'text', span: 2, placeholder: 'After food' },
    { key: 'contraindications', label: 'Allergy / contraindication keywords', type: 'tags', help: 'Matched against patient allergies & conditions', options: opts('penicillin', 'nsaid', 'aspirin', 'sulfa', 'pregnant', 'ulcer', 'asthma', 'kidney', 'liver') },
    { key: 'is_favourite', label: 'Favourite (shows first)', type: 'toggle' },
    { key: 'is_active', label: 'Active', type: 'toggle', default: true },
  ],
}

export const appointmentTypesEntity: EntityDef = {
  table: 'appointment_types', title: 'Appointment types', singular: 'Appointment type', icon: <CalendarClock />, permission: 'masters.manage',
  subtitle: 'Durations & colours used on the calendar and the online booking page.',
  searchColumns: ['name'], order: [{ column: 'name' }],
  columns: [
    { key: 'name', label: 'Type', mobile: 'title', render: (r) => <span className="flex items-center gap-2 font-medium"><span className="size-2.5 rounded-full" style={{ background: String(r.color) }} />{String(r.name)}</span> },
    { key: 'duration', label: 'Duration', mobile: 'meta', render: (r) => `${r.duration} min` },
    { key: 'price', label: 'Price', align: 'right' },
    { key: 'online_bookable', label: 'Online booking' },
    { key: 'is_active', label: 'Active' },
  ],
  fields: [
    { key: 'name', label: 'Name', type: 'text', required: true, span: 2 },
    { key: 'duration', label: 'Duration (min)', type: 'number', default: 30, required: true },
    { key: 'price', label: 'Indicative price', type: 'money' },
    { key: 'color', label: 'Colour', type: 'color', default: '#D2F26B', span: 2 },
    { key: 'online_bookable', label: 'Patients can book online', type: 'toggle', default: true },
    { key: 'is_active', label: 'Active', type: 'toggle', default: true },
  ],
}

export const chairsEntity: EntityDef = {
  table: 'chairs', title: 'Chairs & rooms', singular: 'Chair', icon: <Armchair />, permission: 'settings.manage', scope: 'clinic',
  searchColumns: ['name'], refs: { clinic: 'clinics' },
  columns: [
    { key: 'name', label: 'Name', mobile: 'title', render: (r) => <span className="flex items-center gap-2 font-medium"><span className="size-2.5 rounded-full" style={{ background: String(r.color) }} />{String(r.name)}</span> },
    { key: 'clinic_id', label: 'Branch', mobile: 'subtitle', render: (r, { refs }) => String(refs.clinic?.[String(r.clinic_id)]?.name ?? '—') },
    { key: 'is_active', label: 'Active' },
  ],
  fields: [
    { key: 'name', label: 'Name', type: 'text', required: true },
    { key: 'clinic_id', label: 'Branch', type: 'ref', ref: { table: 'clinics', label: 'name' }, required: true },
    { key: 'color', label: 'Colour', type: 'color', default: '#8DB0E3', span: 2 },
    { key: 'is_active', label: 'Active', type: 'toggle', default: true },
  ],
}

export const expensesEntity: EntityDef = {
  table: 'expenses', title: 'Expenses', singular: 'Expense', icon: <Wallet />, permission: 'expenses.manage', feature: 'expenses', scope: 'clinic',
  searchColumns: ['category', 'vendor', 'description', 'bill_no'], periodField: 'spent_on', sumField: 'amount', order: [{ column: 'spent_on', ascending: false }], refs: { clinic: 'clinics', supplier: 'suppliers', member: 'memberships' },
  quickFilters: [
    { label: 'All', filters: [] }, { label: 'Unpaid / pending', ignorePeriod: true, filters: [{ column: 'status', op: 'in', value: ['pending', 'approved'] }] },
    { label: 'Paid', filters: [{ column: 'status', op: 'eq', value: 'paid' }] },
  ],
  columns: [
    { key: 'spent_on', label: 'Date', sortable: true, mobile: 'subtitle', render: (r) => fmtDate(String(r.spent_on)) },
    { key: 'category', label: 'Category', sortable: true, mobile: 'title', className: 'font-medium' },
    { key: 'vendor', label: 'Vendor / payee', render: (r, { refs }) => <span>{String(refs.supplier?.[String(r.supplier_id)]?.name ?? refs.member?.[String(r.member_id)]?.full_name ?? r.vendor ?? '—')}{r.bill_no ? <span className="ml-1.5 text-xs text-muted">#{String(r.bill_no)}</span> : null}{r.period ? <span className="ml-1.5 text-xs text-muted">{String(r.period)}</span> : null}</span> },
    { key: 'clinic_id', label: 'Branch', render: (r, { refs }) => <span className="text-ink-2">{String(refs.clinic?.[String(r.clinic_id)]?.code ?? '—')}</span> },
    { key: 'method', label: 'Paid via', sortable: true, render: (r) => PAY_METHODS[String(r.method)] ?? String(r.method) },
    { key: 'status', label: 'Status', sortable: true },
    { key: 'amount', label: 'Amount', sortable: true, align: 'right', mobile: 'meta', className: 'font-medium' },
  ],
  fields: [
    { key: 'category', label: 'Category', type: 'select', options: opts('Rent', 'Salaries', 'Lab bills', 'Consumables', 'Equipment', 'Utilities', 'Marketing', 'Maintenance', 'Other'), required: true, default: 'Consumables' },
    { key: 'amount', label: 'Amount', type: 'money', required: true },
    { key: 'spent_on', label: 'Date', type: 'date', required: true },
    { key: 'method', label: 'Paid via', type: 'select', options: payOpts, default: 'upi' },
    { key: 'supplier_id', label: 'Vendor', type: 'ref', ref: { table: 'suppliers', label: 'name', create: { column: 'name', noun: 'vendor' } }, placeholder: 'Pick or add a vendor', showIf: (v) => !v.member_id },
    { key: 'bill_no', label: 'Bill / invoice no.', type: 'text', showIf: (v) => !v.member_id },
    { key: 'due_on', label: 'Pay by', type: 'date', showIf: (v) => v.status !== 'paid' },
    { key: 'clinic_id', label: 'Branch', type: 'ref', ref: { table: 'clinics', label: 'name' }, required: true },
    { key: 'description', label: 'Notes', type: 'textarea' },
    { key: 'status', label: 'Status', type: 'select', options: opts(['pending', 'Pending', 'cream'], ['approved', 'Approved', 'sky'], ['paid', 'Paid', 'mint'], ['rejected', 'Rejected', 'rose']), default: 'pending' },
  ],
  defaults: ({ clinicId }) => ({ spent_on: isoDate(), clinic_id: clinicId || undefined }),
}

export const suppliersEntity: EntityDef = {
  table: 'suppliers', title: 'Suppliers', singular: 'Supplier', icon: <Truck />, permission: 'inventory.manage', feature: 'inventory',
  searchColumns: ['name', 'contact', 'phone'],
  columns: [
    { key: 'name', label: 'Supplier', mobile: 'title', className: 'font-medium' },
    { key: 'contact', label: 'Contact', mobile: 'subtitle' },
    { key: 'phone', label: 'Phone', mobile: 'meta' },
    { key: 'email', label: 'Email' },
    { key: 'gstin', label: 'GSTIN', className: 'font-mono text-xs' },
  ],
  fields: [
    { key: 'name', label: 'Name', type: 'text', required: true, span: 2 },
    { key: 'contact', label: 'Contact person', type: 'text' }, { key: 'phone', label: 'Phone', type: 'phone' },
    { key: 'email', label: 'Email', type: 'email' }, { key: 'gstin', label: 'GSTIN', type: 'text' },
  ],
}

export const inventoryEntity: EntityDef = {
  table: 'inventory_items', title: 'Inventory', singular: 'Item', icon: <Boxes />, permission: 'inventory.manage', feature: 'inventory', scope: 'clinic',
  searchColumns: ['name', 'sku', 'category'], order: [{ column: 'name' }], refs: { supplier: 'suppliers', clinic: 'clinics' },
  columns: [
    { key: 'name', label: 'Item', mobile: 'title', className: 'font-medium' },
    { key: 'category', label: 'Category', mobile: 'subtitle' },
    { key: 'stock', label: 'Stock', mobile: 'meta', render: (r) => {
      const s = Number(r.stock), lvl = Number(r.reorder_level)
      return <div className="w-36"><div className="mb-1 flex justify-between text-xs"><span className={s <= lvl ? 'text-rose font-medium' : ''}>{s} {String(r.unit)}</span><span className="text-muted">min {lvl}</span></div><Progress value={(s / Math.max(1, lvl * 2.5)) * 100} color={s <= lvl ? 'rgb(var(--rose))' : 'rgb(var(--mint))'} height={4} /></div>
    } },
    { key: 'expires_on', label: 'Expiry', render: (r, { cfg }) => {
      if (!r.expires_on) return <span className="text-muted">—</span>
      const d = differenceInDays(parseISO(String(r.expires_on)), new Date())
      const warn = Number(cfg('inventory', 'expiry_warn_days') ?? 45)   // Settings → Inventory → Warn before expiry (days)
      return d < 0 ? <Badge tone="rose">Expired</Badge> : d < warn ? <Badge tone="cream">{d}d left</Badge> : fmtDate(String(r.expires_on))
    } },
    { key: 'supplier_id', label: 'Supplier', render: (r, { refs }) => <span className="text-ink-2">{String(refs.supplier?.[String(r.supplier_id)]?.name ?? '—')}</span> },
    { key: 'cost', label: 'Unit cost', align: 'right' },
  ],
  quickFilters: [{ label: 'All', filters: [] }],
  fields: [
    { key: 'name', label: 'Item name', type: 'text', required: true, span: 2 },
    { key: 'category', label: 'Category', type: 'select', options: opts('Anaesthetics', 'Disposables', 'Restorative', 'Endodontic', 'Prosthodontic', 'Surgical', 'Preventive', 'Sterilisation', 'Orthodontic', 'Other'), default: 'Disposables' },
    { key: 'sku', label: 'SKU', type: 'text' },
    { key: 'stock', label: 'In stock', type: 'number', default: 0, required: true },
    { key: 'unit', label: 'Unit', type: 'select', options: opts('pc', 'box', 'pack', 'kit', 'syringe', 'tube', 'jar', 'bottle'), default: 'box' },
    { key: 'reorder_level', label: 'Reorder at', type: 'number', default: 5 },
    { key: 'cost', label: 'Unit cost', type: 'money', default: 0 },
    { key: 'supplier_id', label: 'Supplier', type: 'ref', ref: { table: 'suppliers', label: 'name' } },
    { key: 'expires_on', label: 'Expiry date', type: 'date' },
    { key: 'clinic_id', label: 'Branch', type: 'ref', ref: { table: 'clinics', label: 'name' }, required: true },
  ],
  defaults: ({ clinicId }) => ({ clinic_id: clinicId || undefined }),
}

export const labOrdersEntity: EntityDef = {
  table: 'lab_orders', title: 'Lab work', singular: 'Lab order', icon: <Beaker />, permission: 'labs.manage', feature: 'lab_orders', scope: 'clinic',
  searchColumns: ['lab_name', 'work_type', 'shade'], periodField: 'sent_on', order: [{ column: 'due_on' }], refs: { patient: 'patients', doctor: 'memberships' },
  quickFilters: [
    { label: 'Open', ignorePeriod: true, filters: [{ column: 'status', op: 'in', value: ['draft', 'sent', 'in_progress', 'remake'] }] },
    { label: 'Received', filters: [{ column: 'status', op: 'eq', value: 'received' }] },
    { label: 'Remakes', filters: [{ column: 'status', op: 'eq', value: 'remake' }] },
    { label: 'Lab billed', filters: [{ column: 'bill_amount', op: 'notnull', value: null }] },
    { label: 'All', filters: [] },
  ],
  columns: [
    { key: 'patient_id', label: 'Patient', mobile: 'title', className: 'font-medium', render: (r, { refs }) => fullName(refs.patient?.[String(r.patient_id)] as never) || '—' },
    { key: 'work_type', label: 'Work', sortable: true, mobile: 'subtitle', render: (r) => <span>{String(r.work_type)} {(r.teeth as number[])?.length ? <span className="text-muted">· {(r.teeth as number[]).join(', ')}</span> : null}{r.shade ? <span className="text-muted"> · {String(r.shade)}</span> : null}</span> },
    { key: 'lab_name', label: 'Lab', sortable: true },
    { key: 'sent_on', label: 'Sent', sortable: true, render: (r) => fmtDate(String(r.sent_on), 'd MMM') },
    { key: 'due_on', label: 'Due', sortable: true, render: (r) => {
      if (!r.due_on) return '—'
      const d = differenceInDays(parseISO(String(r.due_on)), new Date())
      const open = !['received', 'fitted'].includes(String(r.status))
      return <span className={open && d < 0 ? 'text-rose font-medium' : open && d <= 1 ? 'text-cream' : ''}>{fmtDate(String(r.due_on), 'd MMM')}{open && d < 0 ? ` · ${-d}d late` : ''}</span>
    } },
    { key: 'status', label: 'Status', sortable: true, mobile: 'meta', render: (r) => <Badge tone={LAB_STATUS[String(r.status)]?.tone}>{LAB_STATUS[String(r.status)]?.label}</Badge> },
    { key: 'cost', label: 'Cost', sortable: true, align: 'right' },
    { key: 'bill_amount', label: 'Lab bill', align: 'right', render: (r) => {
      if (r.bill_amount == null) return <span className="text-muted">—</span>
      const diff = Number(r.bill_amount) - Number(r.cost ?? 0)
      return <span title={r.bill_no ? `Bill ${String(r.bill_no)}` : undefined} className={diff === 0 ? 'text-mint' : 'text-clay'}>{money(Number(r.bill_amount))}{diff !== 0 ? ` (${diff > 0 ? '+' : ''}${money(diff)})` : ' ✓'}</span>
    } },
  ],
  fields: [
    { key: 'patient_id', label: 'Patient', type: 'ref', ref: { table: 'patients', label: (r) => `${fullName(r as never)} · ${String(r.code)}` }, required: true, span: 2 },
    { key: 'work_type', label: 'Work type', type: 'select', options: opts('PFM crown', 'Zirconia crown', 'E-max crown', 'E-max veneer', 'Bridge', 'Complete denture', 'Partial denture', 'Night guard', 'Clear aligner set', 'Retainer', 'Implant crown'), required: true },
    { key: 'lab_name', label: 'Lab', type: 'text', required: true, default: 'Illusion Dental Lab' },
    { key: 'teeth', label: 'Teeth', type: 'teeth' },
    { key: 'shade', label: 'Shade', type: 'select', options: opts('A1', 'A2', 'A3', 'A3.5', 'B1', 'B2', 'C1', 'BL1') },
    { key: 'cost', label: 'Lab cost', type: 'money' },
    { key: 'sent_on', label: 'Sent on', type: 'date', required: true },
    { key: 'due_on', label: 'Due on', type: 'date' },
    { key: 'doctor_id', label: 'Doctor', type: 'ref', ref: { table: 'memberships', label: 'full_name', filter: { is_clinician: true } } },
    { key: 'status', label: 'Status', type: 'select', options: opts(...Object.entries(LAB_STATUS).map(([k, v]) => [k, v.label, v.tone] as [string, string, string])), default: 'sent' },
    { key: 'clinic_id', label: 'Branch', type: 'ref', ref: { table: 'clinics', label: 'name' }, required: true },
    { key: 'notes', label: 'Instructions to lab', type: 'textarea' },
    { key: 'shade_photo', label: 'Shade photo', type: 'image', help: 'Photo with the shade tab next to the tooth. Kept small; sent to the lab with the order.' },
    { key: 'trial_1_on', label: 'First trial', type: 'date' },
    { key: 'trial_2_on', label: 'Second trial', type: 'date' },
    { key: 'trial_notes', label: 'Trial notes', type: 'textarea', placeholder: 'e.g. Bite high on 36, shade slightly light, contact open mesial' },
    { key: 'remake_reason', label: 'Remake reason', type: 'select', showIf: (v) => v.status === 'remake', options: opts('Shade mismatch', 'Poor fit / open margin', 'High bite', 'Open contact', 'Fracture / chipping', 'Wrong design', 'Impression fault (clinic)', 'Patient changed mind', 'Other') },
    { key: 'bill_no', label: 'Lab bill no.', type: 'text' },
    { key: 'bill_amount', label: 'Lab bill amount', type: 'money', help: 'From the lab\'s bill. Compared with the lab cost above.' },
    { key: 'bill_on', label: 'Lab bill date', type: 'date' },
  ],
  defaults: ({ clinicId }) => ({ sent_on: isoDate(), clinic_id: clinicId || undefined }),
}

export const templatesEntity: EntityDef = {
  table: 'message_templates', title: 'Message templates', singular: 'Template', icon: <MessageSquareText />, permission: 'comms.manage', feature: 'messaging',
  subtitle: 'Use {{patient_name}}, {{date}}, {{time}}, {{doctor_name}}, {{clinic_name}}, {{amount}}, {{booking_link}}…',
  searchColumns: ['name', 'body'],
  columns: [
    { key: 'name', label: 'Template', mobile: 'title', className: 'font-medium' },
    { key: 'channel', label: 'Channel', mobile: 'meta', render: (r) => <Badge tone={r.channel === 'whatsapp' ? 'mint' : r.channel === 'sms' ? 'sky' : 'violet'}>{String(r.channel)}</Badge> },
    { key: 'body', label: 'Message', mobile: 'subtitle', render: (r) => <span className="line-clamp-1 max-w-md text-ink-2">{String(r.body)}</span> },
    { key: 'is_active', label: 'Active' },
  ],
  fields: [
    { key: 'name', label: 'Name', type: 'text', required: true },
    { key: 'key', label: 'Key', type: 'text', required: true, help: 'used by automations' },
    { key: 'channel', label: 'Channel', type: 'select', options: opts(['whatsapp', 'WhatsApp'], ['sms', 'SMS'], ['email', 'Email']), default: 'whatsapp' },
    { key: 'subject', label: 'Email subject', type: 'text', showIf: (v) => v.channel === 'email' },
    { key: 'body', label: 'Message', type: 'textarea', required: true },
    { key: 'is_active', label: 'Active', type: 'toggle', default: true },
  ],
}

export const consentTemplatesEntity: EntityDef = {
  table: 'consent_templates', title: 'Consent forms', singular: 'Consent form', icon: <FileSignature />, permission: 'masters.manage', feature: 'consents',
  quickFilters: [{ label: 'Consent templates', filters: [{ column: 'kind', op: 'eq', value: 'consent' }] }],
  searchColumns: ['name'],
  columns: [
    { key: 'name', label: 'Form', mobile: 'title', className: 'font-medium' },
    { key: 'body', label: 'Text', mobile: 'subtitle', render: (r) => <span className="line-clamp-1 max-w-lg text-ink-2">{String(r.body)}</span> },
    { key: 'is_active', label: 'Active' },
  ],
  fields: [
    { key: 'name', label: 'Name', type: 'text', required: true, span: 2 },
    { key: 'body', label: 'Consent text', type: 'textarea', required: true, help: '{{patient_name}} {{teeth}} {{doctor_name}}' },
    { key: 'is_active', label: 'Active', type: 'toggle', default: true },
  ],
}

export const clinicsEntity: EntityDef = {
  table: 'clinics', title: 'Branches', singular: 'Branch', icon: <Building2 />, permission: 'settings.manage', deletable: false,
  searchColumns: ['name', 'city', 'code'],
  columns: [
    { key: 'name', label: 'Branch', mobile: 'title', className: 'font-medium' },
    { key: 'code', label: 'Code', className: 'font-mono text-xs' },
    { key: 'city', label: 'City', mobile: 'subtitle' },
    { key: 'phone', label: 'Phone' },
    { key: 'is_active', label: 'Active', mobile: 'meta' },
  ],
  fields: [
    { key: 'name', label: 'Branch name', type: 'text', required: true, span: 2 },
    { key: 'code', label: 'Short code', type: 'text', required: true }, { key: 'city', label: 'City', type: 'text' },
    { key: 'address', label: 'Address', type: 'textarea' },
    { key: 'locality', label: 'Area / locality', type: 'text', placeholder: 'Sector 21' }, { key: 'pincode', label: 'PIN code', type: 'text', placeholder: '122016' },
    { key: 'state', label: 'State', type: 'text', placeholder: 'Haryana' }, { key: 'map_url', label: 'Google Maps link', type: 'text', placeholder: 'https://maps.app.goo.gl/…', help: 'Open your clinic in Google Maps, tap Share and paste the link.' },
    { key: 'phone', label: 'Phone', type: 'phone' }, { key: 'email', label: 'Email', type: 'email' },
    { key: 'is_active', label: 'Active', type: 'toggle', default: true },
  ],
  beforeSave: (v: R) => ({ ...v, working_hours: v.working_hours ?? { mon: { open: true, from: '10:00', to: '20:00' }, tue: { open: true, from: '10:00', to: '20:00' }, wed: { open: true, from: '10:00', to: '20:00' }, thu: { open: true, from: '10:00', to: '20:00' }, fri: { open: true, from: '10:00', to: '20:00' }, sat: { open: true, from: '10:00', to: '18:00' }, sun: { open: false, from: '10:00', to: '14:00' } } }),
}

export const leadsEntity: EntityDef = {
  table: 'leads', title: 'Leads', singular: 'Lead', icon: <Megaphone />, scope: undefined,
  searchColumns: ['name', 'clinic_name', 'city', 'phone'], order: [{ column: 'created_at', ascending: false }],
  columns: [
    { key: 'name', label: 'Name', mobile: 'title', className: 'font-medium' },
    { key: 'clinic_name', label: 'Clinic', mobile: 'subtitle' },
    { key: 'city', label: 'City' }, { key: 'phone', label: 'Phone' },
    { key: 'plan', label: 'Plan', render: (r) => <Badge tone="violet">{String(r.plan ?? '—')}</Badge> },
    { key: 'status', label: 'Status', mobile: 'meta' },
    { key: 'created_at', label: 'Received', render: (r) => fmtDate(String(r.created_at), 'd MMM') },
  ],
  fields: [
    { key: 'name', label: 'Name', type: 'text', required: true }, { key: 'clinic_name', label: 'Clinic', type: 'text' },
    { key: 'phone', label: 'Phone', type: 'phone', required: true }, { key: 'email', label: 'Email', type: 'email' },
    { key: 'city', label: 'City', type: 'text' },
    { key: 'plan', label: 'Interested in', type: 'select', options: opts('starter', 'growth', 'enterprise') },
    { key: 'status', label: 'Status', type: 'select', options: opts(['new', 'New', 'accent'], ['contacted', 'Contacted', 'sky'], ['demo', 'Demo booked', 'violet'], ['won', 'Won', 'mint'], ['lost', 'Lost', 'rose']), default: 'new' },
    { key: 'message', label: 'Notes', type: 'textarea' },
  ],
}

export { money }
