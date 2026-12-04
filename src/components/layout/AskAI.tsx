/* "Ask DentoSys": a chat over the clinic's own data (today's patients, collections, dues, a patient's history).
   Answers come from the `ai` Edge Function; each question spends one from the clinic's daily allowance. */
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowUp, Sparkles, Trash2, UserRound } from 'lucide-react'
import { useTenant } from '@/app/tenant'
import { aiAsk, quotaLabel, useAiQuota, type AiChatTurn } from '@/lib/ai'
import { cn, fullName } from '@/lib/utils'
import { Button } from '@/components/ui/core'
import { Drawer } from '@/components/ui/overlay'

const SUGGESTIONS = [
  'How many patients today?',
  'Total collection today, by payment mode',
  'Who is still to come today?',
  'Who has the biggest pending dues?',
  'How many new patients this month?',
  'Which follow-ups are due this week?',
]

const storeKey = (org?: string) => `dentosys.ask.${org ?? ''}`

export function AskAIButton() {
  const { has, cfg } = useTenant()
  const [open, setOpen] = useState(false)
  if (!has('ai') || cfg<boolean>('ai', 'chat') === false) return null
  return (
    <>
      <button onClick={() => setOpen(true)} title="Ask DentoSys (AI)"
        className="glass flex h-10 items-center gap-2 rounded-full px-3 text-sm text-ink-2 transition hover:text-ink lg:px-4">
        <Sparkles className="size-4 text-accent" /><span className="hidden whitespace-nowrap lg:inline">Ask AI</span>
      </button>
      <AskAIDrawer open={open} onClose={() => setOpen(false)} />
    </>
  )
}

function AskAIDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { org, clinicId, clinic, can } = useTenant()
  const nav = useNavigate()
  const { quota } = useAiQuota(open)
  const [turns, setTurns] = useState<AiChatTurn[]>(() => { try { return JSON.parse(sessionStorage.getItem(storeKey(org?.id)) ?? '[]') } catch { return [] } })
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => { try { sessionStorage.setItem(storeKey(org?.id), JSON.stringify(turns.slice(-20))) } catch { /* ignore */ } }, [turns, org?.id])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [turns, busy, open])

  const out = quota?.left === 0
  const ask = async (q: string) => {
    q = q.trim()
    if (!q || busy || !org) return
    setText(''); setBusy(q)
    try {
      const r = await aiAsk(org.id, clinicId === 'all' ? null : clinicId, q, turns)
      setTurns((t) => [...t, { q, a: r.answer, patients: r.patients }])
    } catch (e) {
      setTurns((t) => [...t, { q, a: (e as Error).message, error: true }])
    } finally { setBusy(null) }
  }

  const scope = clinicId === 'all' ? 'all branches' : clinic?.name ?? 'this branch'
  return (
    <Drawer open={open} onClose={onClose} width={500}
      title={<span className="flex items-center gap-2"><Sparkles className="size-4 text-accent" />Ask DentoSys</span>}
      subtitle={<>{quota ? <span className={cn(out && 'text-clay')}>{quotaLabel(quota)}</span> : 'AI answers from your clinic data'} · {scope}</>}
      footer={
        <form className="flex w-full items-end gap-2" onSubmit={(e) => { e.preventDefault(); ask(text) }}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={600} disabled={out}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(text) } }}
            placeholder={out ? 'Daily AI limit reached — resets at midnight' : 'Ask about patients, today, dues…'}
            className="field max-h-32 min-h-[44px] flex-1 resize-none" />
          <Button type="submit" variant="primary" size="icon" className="size-11 shrink-0" loading={!!busy} disabled={!text.trim() || out} aria-label="Ask"><ArrowUp className="size-4" /></Button>
        </form>
      }>
      <p className="mb-3 text-[11px] text-muted">AI answers are an administrative aid, not clinical advice. Verify clinical details in the patient's record.</p>
      {turns.length === 0 && !busy && (
        <div className="space-y-4">
          <div className="rounded-2xl border hairline p-4 text-sm text-ink-2">
            Ask about your clinic in English or Hinglish: “aaj kitne patient hain?”, “what did we give Ramesh last time?”. Answers use only your clinic’s records{!can('billing.view') && '; amounts need billing access'}. Questions about anything else are not answered but still use a request. Chats are kept for 30 days for quality review.
          </div>
          <div className="label">Try</div>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.filter((s) => can('billing.view') || !/collection|dues/i.test(s)).map((s) => (
              <button key={s} disabled={out} onClick={() => ask(s)} className="rounded-full border hairline px-3 py-1.5 text-sm text-ink-2 transition hover:border-accent/50 hover:text-ink disabled:opacity-50">{s}</button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-4">
        {turns.map((t, i) => (
          <div key={i} className="space-y-2">
            <Bubble me>{t.q}</Bubble>
            <Bubble error={t.error}>
              {t.a}
              {!!t.patients?.length && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {t.patients.map((p) => (
                    <button key={p.id} onClick={() => { onClose(); nav(`/app/patients/${p.id}?tab=quick`) }}
                      className="flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-1 text-xs text-accent-text hover:bg-accent/25"><UserRound className="size-3" />{fullName(p)} · {p.code}</button>
                  ))}
                </div>
              )}
            </Bubble>
          </div>
        ))}
        {busy && (
          <div className="space-y-2">
            <Bubble me>{busy}</Bubble>
            <Bubble><span className="inline-flex gap-1">{[0, 1, 2].map((d) => <motion.span key={d} className="size-1.5 rounded-full bg-current" animate={{ opacity: [0.2, 1, 0.2] }} transition={{ duration: 1, repeat: Infinity, delay: d * 0.18 }} />)}</span></Bubble>
          </div>
        )}
        {turns.length > 0 && !busy && (
          <button onClick={() => setTurns([])} className="mx-auto flex items-center gap-1.5 text-xs text-muted hover:text-ink"><Trash2 className="size-3.5" />Clear chat</button>
        )}
        <div ref={end} />
      </div>
    </Drawer>
  )
}

function Bubble({ me, error, children }: { me?: boolean; error?: boolean; children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={cn('flex', me && 'justify-end')}>
      <div className={cn('max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
        me ? 'rounded-br-md bg-accent text-accent-ink' : error ? 'rounded-bl-md border border-clay/40 bg-clay/10 text-ink' : 'rounded-bl-md glass')}>
        {children}
      </div>
    </motion.div>
  )
}
