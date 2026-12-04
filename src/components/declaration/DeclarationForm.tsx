/* The self-declaration form (medical questions + consent), bilingual. Used at check-in, from Quick look,
   and by patients after booking online. Answers: yes/no questions store "No", "Yes" or "Yes: details". */
import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/core'
import { Input } from '@/components/ui/form'
import type { DeclarationQuestion } from '@/data/types'

export type Answers = Record<string, string>

const split = (v?: string) => {
  const s = (v ?? '').trim()
  if (/^no\b/i.test(s) || s === 'नहीं') return { yn: 'no' as const, detail: '' }
  if (/^yes\b/i.test(s)) return { yn: 'yes' as const, detail: s.replace(/^yes\s*:?\s*/i, '') }
  return { yn: s ? ('yes' as const) : (null as null), detail: s }
}

export function DeclarationForm({ questions, body, initial, submitLabel = 'Save', busy, onSubmit, secondary, compact }: {
  questions: DeclarationQuestion[]; body: string; initial?: Answers; submitLabel?: string; busy?: boolean
  onSubmit: (answers: Answers) => void; secondary?: React.ReactNode; compact?: boolean
}) {
  const [a, setA] = useState<Answers>(initial ?? {})
  const [agreed, setAgreed] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { setA(initial ?? {}) }, [initial])
  const set = (id: string, v: string) => setA((s) => ({ ...s, [id]: v }))
  const submit = () => {
    if (!agreed) { setErr('Please tick the consent box / कृपया सहमति पर टिक करें'); return }
    setErr('')
    const clean = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v))
    onSubmit(clean)
  }
  return (
    <div className="space-y-4">
      <ol className="space-y-3.5">
        {questions.map((q, i) => {
          const v = split(a[q.id])
          return (
            <li key={q.id} className="rounded-2xl border hairline p-3.5">
              <div className="text-sm font-medium">{i + 1}. {q.en}</div>
              {q.hi && <div className="text-sm text-ink-2">{q.hi}</div>}
              {q.type === 'yesno_detail' ? (
                <div className="mt-2.5 space-y-2">
                  <div className="flex gap-2">
                    {(['no', 'yes'] as const).map((k) => (
                      <button key={k} type="button" onClick={() => set(q.id, k === 'no' ? 'No' : v.detail ? `Yes: ${v.detail}` : 'Yes')}
                        className={cn('rounded-full border px-4 py-1.5 text-sm transition', v.yn === k ? (k === 'yes' ? 'border-clay bg-clay/15 text-clay' : 'border-mint bg-mint/15 text-mint') : 'hairline text-ink-2 hover:text-ink')}>
                        {k === 'no' ? 'No / नहीं' : 'Yes / हाँ'}
                      </button>
                    ))}
                  </div>
                  {v.yn === 'yes' && <Input value={v.detail} onChange={(e) => set(q.id, e.target.value ? `Yes: ${e.target.value}` : 'Yes')} placeholder="Details / विवरण (which medicine, since when…)" />}
                </div>
              ) : (
                <Input className="mt-2.5" value={a[q.id] ?? ''} onChange={(e) => set(q.id, e.target.value)} placeholder="Answer / जवाब" />
              )}
            </li>
          )
        })}
      </ol>
      <div className="rounded-2xl bg-[rgb(var(--line)/0.05)] p-4">
        <div className="label mb-2">Consent / सहमति</div>
        <p className={cn('whitespace-pre-line text-sm text-ink-2', compact && 'max-h-40 overflow-y-auto pr-1')}>{body}</p>
        <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-[rgb(var(--accent))]" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>I have read and agree to the above. / मैंने ऊपर लिखा पढ़ लिया है और मैं सहमत हूँ।</span>
        </label>
      </div>
      {err && <div className="text-sm text-rose">{err}</div>}
      <div className="flex flex-wrap justify-end gap-2">{secondary}<Button variant="primary" loading={busy} onClick={submit}>{submitLabel}</Button></div>
    </div>
  )
}
