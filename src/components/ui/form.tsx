import { toast } from 'sonner'
import { useEffect, useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, useRef, useLayoutEffect } from 'react'
import { motion } from 'framer-motion'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { localPart, normPhone, cleanLocalInput } from '@/lib/phone'
import type { FieldDef } from '@/config/fields'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { fileToDataUrl } from '@/lib/image'
import { ADULT_LOWER, ADULT_UPPER } from '@/config/dental'
import { isLegacyPage } from '@/app/LegacyLook'

export function Label({ children, required, help }: { children: ReactNode; required?: boolean; help?: string }) {
  const id = useId()
  const legacy = isLegacyPage()
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-2">
      <span {...(legacy ? {} : { id, 'data-field-label': true })} className="text-[13px] font-medium text-ink-2">{children}{required && <span className="text-rose"> *</span>}</span>
      {help && <span className="text-[11px] text-muted">{help}</span>}
    </div>
  )
}

/** Gives a form control an accessible name: the <Label> rendered just before it in the same block, else its placeholder.
 *  Skipped on the public booking page (it keeps its markup exactly as it was). */
function useFieldLabel<T extends HTMLElement>(placeholder?: string) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || isLegacyPage()) return
    if (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby') || el.closest('label')) return
    if (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) return
    let scope: HTMLElement | null = el.parentElement
    for (let depth = 0; scope && depth < 3; depth++, scope = scope.parentElement) {
      const labels = [...scope.querySelectorAll<HTMLElement>('[data-field-label]')].filter((l) => !el.contains(l) && l.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
      const last = labels[labels.length - 1]
      if (last) { el.setAttribute('aria-labelledby', last.id); return }
    }
    if (placeholder) el.setAttribute('aria-label', placeholder)
  })
  return ref
}

export function Input(p: InputHTMLAttributes<HTMLInputElement>) {
  const ref = useFieldLabel<HTMLInputElement>(p.placeholder)
  return <input ref={ref} {...p} className={cn('field', p.className)} />
}
/** Mobile number with a fixed +91 prefix. Emits the stored form (+919811012345). */
export function PhoneInput({ value, onChange, className, placeholder = '98110 12345', ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value?: string | null; onChange: (v: string) => void }) {
  const [text, setText] = useState(() => cleanLocalInput(localPart(value)))
  const fieldRef = useFieldLabel<HTMLInputElement>('Mobile number')
  const caretRef = useRef<{ el: HTMLInputElement; pos: number } | null>(null)
  useLayoutEffect(() => { const c = caretRef.current; if (c && document.activeElement === c.el) c.el.setSelectionRange(c.pos, c.pos); caretRef.current = null }, [text])
  useEffect(() => { if (normPhone(text) !== normPhone(value)) setText(cleanLocalInput(localPart(value))) }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  const intl = text.trim().startsWith('+')
  return (
    <div className={cn('relative', className)}>
      {!intl && <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 select-none text-sm font-medium text-ink-2">+91</span>}
      <input ref={fieldRef} {...rest} type="tel" inputMode="tel" autoComplete={rest.autoComplete ?? 'tel-national'} value={text} placeholder={placeholder}
        onChange={(e) => {
          const el = e.target, raw = el.value, caret = el.selectionStart ?? raw.length
          const t = cleanLocalInput(raw)
          // keep the caret after the same number of digits it was after, even if spaces / a +91 were removed
          const digitsBefore = raw.slice(0, caret).replace(/\D/g, '').length - (raw.replace(/\D/g, '').length - t.replace(/\D/g, '').length)
          let pos = 0, seen = 0; while (pos < t.length && seen < Math.max(0, digitsBefore)) { if (/\d/.test(t[pos])) seen++; pos++ }
          caretRef.current = { el, pos }
          setText(t); onChange(normPhone(t))
        }}
        onBlur={(e) => { const n = normPhone(e.target.value); if (n && !intl) setText(localPart(n).replace(/^(\d{5})(\d{5})$/, '$1 $2')); rest.onBlur?.(e) }}
        className={cn('field', !intl && 'pl-12')} />
    </div>
  )
}

export function Textarea(p: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useFieldLabel<HTMLTextAreaElement>(p.placeholder)
  return <textarea ref={ref} rows={3} {...p} className={cn('field resize-y', p.className)} />
}
export function Select({ options, placeholder, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[]; placeholder?: string }) {
  const ref = useFieldLabel<HTMLSelectElement>(placeholder)
  return (
    <select ref={ref} {...p} className={cn('field appearance-none bg-[url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2712%27 height=%2712%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%23999%27 stroke-width=%272%27%3E%3Cpath d=%27m6 9 6 6 6-6%27/%3E%3C/svg%3E")] bg-[length:14px] bg-[right_12px_center] bg-no-repeat pr-9', p.className)}>
      {placeholder != null && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

export function Toggle({ checked, onChange, disabled, size = 'md', label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; size?: 'sm' | 'md'; label?: string }) {
  const w = size === 'sm' ? 'w-9 h-5' : 'w-11 h-6'
  const k = size === 'sm' ? 16 : 20
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cn('relative shrink-0 rounded-full transition-colors duration-200 before:absolute before:-inset-1.5 disabled:opacity-40', w, checked ? 'bg-accent' : 'bg-[rgb(var(--line)/0.15)]')}>
      <motion.span className="absolute top-[2px] rounded-full bg-white shadow" style={{ width: k, height: k }}
        animate={{ left: checked ? `calc(100% - ${k + 2}px)` : 2, backgroundColor: checked ? 'rgb(var(--accent-ink))' : '#ffffff' }}
        transition={{ type: 'spring', stiffness: 500, damping: 32 }} />
    </button>
  )
}

export function TagsInput({ value, onChange, placeholder, suggestions = [] }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: string[] }) {
  const [text, setText] = useState('')
  const add = (t: string) => { const v = t.trim(); if (v && !value.includes(v)) onChange([...value, v]); setText('') }
  const rest = suggestions.filter((s) => !value.includes(s))
  return (
    <div>
      <div className="field flex flex-wrap items-center gap-1.5 !py-2">
        {value.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full bg-accent/18 px-2 py-0.5 text-xs text-accent-text">
            {t}<button type="button" onClick={() => onChange(value.filter((x) => x !== t))}><X className="size-3" /></button>
          </span>
        ))}
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={value.length ? '' : placeholder ?? 'Type and press Enter'}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(text) } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1)) }}
          onBlur={() => text && add(text)} className="min-w-[80px] flex-1 bg-transparent text-sm outline-none" />
      </div>
      {rest.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{rest.slice(0, 8).map((s) => <button type="button" key={s} onClick={() => add(s)} className="rounded-full border hairline px-2 py-0.5 text-[11px] text-muted hover:text-ink">+ {s}</button>)}</div>}
    </div>
  )
}

export function MultiSelect({ value, onChange, options }: { value: string[]; onChange: (v: string[]) => void; options: { value: string; label: string }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value)
        return (
          <button type="button" key={o.value} onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={cn('rounded-full border px-3 py-1.5 text-xs transition', on ? 'border-transparent bg-accent text-accent-ink' : 'hairline text-muted hover:text-ink')}>{o.label}</button>
        )
      })}
    </div>
  )
}

export function TeethPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const row = (teeth: number[]) => (
    <div className="flex gap-[3px]">
      {teeth.map((t) => {
        const on = value.includes(t)
        return <button type="button" key={t} onClick={() => onChange(on ? value.filter((x) => x !== t) : [...value, t].sort())}
          className={cn('h-7 flex-1 min-w-0 rounded-md text-[10px] num transition', on ? 'bg-accent text-accent-ink' : 'bg-[rgb(var(--line)/0.06)] text-muted hover:text-ink')}>{t}</button>
      })}
    </div>
  )
  return <div className="space-y-1">{row(ADULT_UPPER)}{row(ADULT_LOWER)}</div>
}

/** Reference select: loads options from a table. */
export function RefSelect({ field, value, onChange }: { field: FieldDef; value: string; onChange: (v: string) => void }) {
  const { org } = useTenant()
  const [options, setOptions] = useState<{ value: string; label: string }[]>([])
  useEffect(() => {
    if (!field.ref) return
    const filters = Object.entries(field.ref.filter ?? {}).map(([column, v]) => ({ column, op: (Array.isArray(v) ? 'in' : 'eq') as 'in' | 'eq', value: v }))
    if (org && field.ref.table !== 'profiles') filters.push({ column: 'org_id', op: 'eq', value: org.id })
    void db.table(field.ref.table).list({ filters }).then(({ rows }) => {
      const lbl = field.ref!.label
      setOptions(rows.map((r) => ({ value: r.id, label: typeof lbl === 'function' ? lbl(r as never) : String((r as never)[lbl] ?? r.id) })))
    })
  }, [field, org])
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const create = field.ref?.create
  const add = async () => {
    if (!create || !name.trim() || !org) return
    setBusy(true)
    try {
      const row = await db.table(field.ref!.table).insert({ org_id: org.id, [create.column]: name.trim(), ...create.extra } as never) as { id: string }
      setOptions((o) => [...o, { value: row.id, label: name.trim() }].sort((a, b) => a.label.localeCompare(b.label)))
      onChange(row.id); setAdding(false); setName('')
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  if (adding) return (
    <div className="flex gap-2">
      <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void add() } if (e.key === 'Escape') setAdding(false) }} placeholder={`New ${create?.noun ?? ''} name`} />
      <button type="button" disabled={busy} onClick={() => void add()} className="shrink-0 rounded-xl bg-accent px-3 text-sm font-medium text-accent-ink disabled:opacity-60">Add</button>
      <button type="button" onClick={() => setAdding(false)} className="shrink-0 px-1 text-sm text-muted">Cancel</button>
    </div>
  )
  return <Select value={value ?? ''} onChange={(e) => { if (e.target.value === '__new') setAdding(true); else onChange(e.target.value) }}
    options={create ? [...options, { value: '__new', label: `＋ Add new ${create.noun}…` }] : options} placeholder={field.placeholder ?? 'Select…'} />
}

/** Renders any FieldDef. */
export function FieldInput({ field, value, onChange }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const common = { placeholder: field.placeholder, disabled: field.readOnly, required: field.required }
  switch (field.type) {
    case 'textarea': return <Textarea {...common} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />
    case 'number': case 'money': case 'percent':
      return (
        <div className="relative">
          {field.type === 'money' && <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">₹</span>}
          <Input {...common} type="number" min={field.min} max={field.max} step={field.step ?? 'any'} value={value == null ? '' : String(value)}
            onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} className={cn(field.type === 'money' && 'pl-7', field.type === 'percent' && 'pr-8')} />
          {field.type === 'percent' && <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">%</span>}
        </div>
      )
    case 'date': return <Input {...common} type="date" value={(value as string)?.slice(0, 10) ?? ''} onChange={(e) => onChange(e.target.value || null)} />
    case 'datetime': return <Input {...common} type="datetime-local" value={value ? String(value).slice(0, 16) : ''} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} />
    case 'time': return <Input {...common} type="time" value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />
    case 'select': return <Select {...common} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} options={field.options ?? []} placeholder={field.required ? undefined : 'Select…'} />
    case 'multiselect': return <MultiSelect value={(value as string[]) ?? []} onChange={onChange} options={field.options ?? []} />
    case 'tags': return <TagsInput value={(value as string[]) ?? []} onChange={onChange} placeholder={field.placeholder} suggestions={field.options?.map((o) => o.value)} />
    case 'toggle': return <Toggle label={field.label} checked={!!value} onChange={onChange} disabled={field.readOnly} />
    case 'ref': return <RefSelect field={field} value={value as string} onChange={onChange} />
    case 'phone': return <PhoneInput required={common.required} disabled={common.disabled} value={(value as string) ?? ''} onChange={(v) => onChange(v)} />
    case 'email': return <Input {...common} type="email" value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />
    case 'color': return (
      <div className="flex items-center gap-2"><input type="color" value={(value as string) || '#D2F26B'} onChange={(e) => onChange(e.target.value)} className="h-10 w-14 cursor-pointer rounded-lg border hairline bg-transparent" /><Input value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} /></div>
    )
    case 'teeth': return <TeethPicker value={(value as number[]) ?? []} onChange={onChange} />
    case 'image': return <ImageField value={(value as string) ?? null} onChange={onChange} disabled={field.readOnly} />
    default: return <Input {...common} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />
  }
}

/** A photo kept as a resized JPEG data URL (e.g. a lab shade photo). Opens the camera on phones. */
export function ImageField({ value, onChange, disabled }: { value: string | null; onChange: (v: string | null) => void; disabled?: boolean }) {
  const [busy, setBusy] = useState(false)
  const pick = async (f?: File) => { if (!f) return; setBusy(true); try { onChange(await fileToDataUrl(f, 1000, 'image/jpeg')) } finally { setBusy(false) } }
  return (
    <div className="flex items-center gap-3">
      {value ? <a href={value} target="_blank" rel="noreferrer"><img src={value} alt="" className="size-20 rounded-xl border hairline object-cover" /></a>
        : <div className="grid size-20 place-items-center rounded-xl border border-dashed hairline text-[11px] text-muted">No photo</div>}
      {!disabled && <div className="flex flex-col gap-1.5">
        <label className="cursor-pointer"><input type="file" accept="image/*" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} /><span className="inline-flex h-9 items-center rounded-full border hairline px-3.5 text-sm hover:border-accent">{busy ? 'Loading…' : value ? 'Change photo' : 'Add photo'}</span></label>
        {value && <button type="button" onClick={() => onChange(null)} className="text-left text-xs text-rose">Remove</button>}
      </div>}
    </div>
  )
}

/** A grid of fields bound to an object. */
export function FieldGrid({ fields, values, onChange }: { fields: FieldDef[]; values: Record<string, unknown>; onChange: (k: string, v: unknown) => void }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {fields.filter((f) => !f.showIf || f.showIf(values)).map((f) => (
        <div key={f.key} className={cn(f.span === 2 || ['textarea', 'tags', 'multiselect', 'teeth', 'image'].includes(f.type) ? 'sm:col-span-2' : '', f.type === 'toggle' && 'flex items-center justify-between gap-4 rounded-xl border hairline px-3.5 py-2.5 sm:col-span-2')}>
          {f.type === 'toggle'
            ? <><div><div className="text-sm">{f.label}</div>{f.help && <div className="text-xs text-muted">{f.help}</div>}</div><FieldInput field={f} value={values[f.key]} onChange={(v) => onChange(f.key, v)} /></>
            : <><Label required={f.required} help={f.help}>{f.label}</Label><FieldInput field={f} value={values[f.key]} onChange={(v) => onChange(f.key, v)} /></>}
        </div>
      ))}
    </div>
  )
}
