/* Structured procedure note: the fields of one template (RCT, extraction, implant…). Answers are strings keyed by field. */
import type { ProcTemplate } from '@/config/procedures'
import { procLines } from '@/config/procedures'
import { cn } from '@/lib/utils'
import { Input, Label, MultiSelect, Select, Textarea, Toggle } from '@/components/ui/form'

export function ProcedureForm({ t, value, onChange }: { t: ProcTemplate; value: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  const set = (k: string, v: string) => onChange({ ...value, [k]: v })
  return (
    <div className="grid gap-3 sm:grid-cols-2" data-proc-form={t.key}>
      {t.fields.map((f) => {
        const full = !f.half || f.type === 'chips' || f.type === 'per' || f.type === 'textarea'
        if (f.type === 'per') {
          const chips = (value[f.of!] ?? '').split(',').filter(Boolean)
          if (!chips.length) return null
          return (
            <div key={f.key} className="sm:col-span-2">
              <Label>{f.label}{f.unit ? ` (${f.unit})` : ''}</Label>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {chips.map((c) => (
                  <label key={c} className="flex items-center gap-1.5 rounded-xl border hairline px-2 py-1">
                    <span className="w-9 shrink-0 text-xs font-medium text-muted">{c}</span>
                    <input inputMode={f.unit ? 'decimal' : 'text'} value={value[`${f.key}_${c}`] ?? ''} onChange={(e) => set(`${f.key}_${c}`, e.target.value)} placeholder={f.placeholder ?? (f.unit ? '0.0' : '')}
                      aria-label={`${f.label} ${c}`} className="min-w-0 flex-1 bg-transparent py-1 text-sm outline-none num" />
                  </label>
                ))}
              </div>
            </div>
          )
        }
        return (
          <div key={f.key} className={cn(full && 'sm:col-span-2')}>
            {f.type !== 'toggle' && <Label>{f.label}{f.unit ? ` (${f.unit})` : ''}</Label>}
            {f.type === 'select' && <Select value={value[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} placeholder="Choose…" options={f.options!.map((o) => ({ value: o, label: o }))} />}
            {f.type === 'chips' && <MultiSelect value={(value[f.key] ?? '').split(',').filter(Boolean)} onChange={(v) => set(f.key, v.join(','))} options={f.options!.map((o) => ({ value: o, label: o }))} />}
            {f.type === 'text' && <Input value={value[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} placeholder={f.placeholder} />}
            {f.type === 'number' && <Input inputMode="decimal" value={value[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} placeholder={f.placeholder} />}
            {f.type === 'textarea' && <Textarea rows={2} value={value[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} placeholder={f.placeholder} />}
            {f.type === 'toggle' && <label className="flex h-full min-h-10 items-center gap-2.5 text-sm"><Toggle checked={value[f.key] === 'yes'} onChange={(on) => set(f.key, on ? 'yes' : '')} label={f.label} />{f.label}</label>}
          </div>
        )
      })}
    </div>
  )
}

/** Read-only view of a templated note. */
export function ProcedureView({ t, value }: { t: ProcTemplate; value: Record<string, string> }) {
  const lines = procLines(t, value)
  return (
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
      {lines.map((l) => <div key={l.label} className={cn(l.value.length > 40 && 'sm:col-span-2')}><dt className="label mb-0.5">{l.label}</dt><dd className="whitespace-pre-line text-ink-2">{l.value}</dd></div>)}
    </dl>
  )
}
