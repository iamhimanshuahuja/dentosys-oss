/* Settings → Tally / Busy export. Builds the file in the browser from invoices (issued, partly paid, paid), payments
   (receipts and refunds) and paid expenses for the chosen period and branch. Ledger names live in the feature config. */
import { useState } from 'react'
import { Download, FileCode2, FileSpreadsheet, Receipt, Wallet, BadgeIndianRupee } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { downloadCsv, fullName, money, sum } from '@/lib/utils'
import { buildVouchers, busyRows, DEFAULT_LEDGERS, downloadText, tallyXml, type Ledgers } from '@/lib/accounting'
import { defaultFeatureConfig, featureByKey } from '@/config/features'
import { Button, Card, PageHeader } from '@/components/ui/core'
import { FieldGrid, Toggle } from '@/components/ui/form'
import { PeriodPicker, usePeriod } from '@/components/PeriodPicker'

export default function AccountingExport() {
  const { org, features, can, clinicId, clinics } = useTenant()
  const p = usePeriod(org?.settings.week_starts_on ?? 1)
  const row = features.accounting_export
  const cfg = { ...defaultFeatureConfig(featureByKey.accounting_export), ...(row?.config ?? {}) } as Record<string, unknown>
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null)
  const [inc, setInc] = useState({ sales: true, receipts: true, expenses: true })
  const { from, to } = p.range
  const big = { limit: 5000 }
  const invoices = useList('invoices', { ...big, filters: [{ column: 'issued_on', op: 'gte', value: from }, { column: 'issued_on', op: 'lte', value: to }, { column: 'status', op: 'in', value: ['issued', 'partial', 'paid'] }] }, { scope: 'clinic' }).rows
  const payments = useList('payments', { ...big, filters: [{ column: 'received_on', op: 'gte', value: from }, { column: 'received_on', op: 'lte', value: to }] }, { scope: 'clinic' }).rows.filter((x) => !x.deleted_at)
  const expenses = useList('expenses', { ...big, filters: [{ column: 'spent_on', op: 'gte', value: from }, { column: 'spent_on', op: 'lte', value: to }, { column: 'status', op: 'eq', value: 'paid' }] }, { scope: 'clinic' }).rows
  const pids = [...new Set([...invoices, ...payments].map((x) => x.patient_id))]
  const P = useIndex(useList('patients', { limit: 5000, filters: [{ column: 'id', op: 'in', value: pids }] }, { enabled: pids.length > 0 }).rows)
  const payInvIds = [...new Set(payments.map((x) => x.invoice_id).filter(Boolean))] as string[]
  const I = useIndex(useList('invoices', { limit: 5000, filters: [{ column: 'id', op: 'in', value: payInvIds }] }, { enabled: payInvIds.length > 0 }).rows)

  const L: Ledgers = { ...DEFAULT_LEDGERS, ...(Object.fromEntries(Object.keys(DEFAULT_LEDGERS).map((k) => [k, String(cfg[k] || (DEFAULT_LEDGERS as unknown as Record<string, string>)[k])]))) } as Ledgers
  const branch = clinicId === 'all' ? 'all-branches' : (clinics.find((c) => c.id === clinicId)?.name ?? 'branch').toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const build = () => buildVouchers({
    invoices: inc.sales ? invoices : [], payments: inc.receipts ? payments : [], expenses: inc.expenses ? expenses : [],
    patientName: (id) => { const pt = P[id]; return pt ? `${fullName(pt)}${pt.code ? ` (${pt.code})` : ''}` : 'Patient' }, invoiceNo: (id) => (id ? I[id]?.number : undefined),
  }, L)
  const name = `dentosys-${branch}-${from}-to-${to}`
  const tally = () => {
    const { vouchers, groups } = build(); if (!vouchers.length) return toast.error('Nothing to export for this period')
    downloadText(`${name}-tally.xml`, tallyXml(vouchers, groups, { company: String(cfg.tally_company || ''), withLedgers: cfg.with_ledgers !== false }), 'application/xml')
    toast.success(`${vouchers.length} vouchers exported for Tally`)
  }
  const busy = () => {
    const { vouchers } = build(); if (!vouchers.length) return toast.error('Nothing to export for this period')
    downloadCsv(`${name}-busy.csv`, busyRows(vouchers)); toast.success(`${vouchers.length} vouchers exported for Busy`)
  }
  const saveLedgers = async () => {
    const config = { ...cfg, ...draft }
    if (row) await db.table('org_features').update(row.id, { config })
    else await db.table('org_features').insert({ org_id: org!.id, feature_key: 'accounting_export', enabled: true, config })
    setDraft(null); toast.success('Ledger names saved')
  }
  const receipts = payments.filter((x) => x.kind !== 'refund'); const refunds = payments.filter((x) => x.kind === 'refund')
  const tiles = [
    { key: 'sales' as const, icon: <Receipt />, title: 'Sales', sub: `${invoices.length} invoice${invoices.length === 1 ? '' : 's'} · GST ${money(sum(invoices.map((i) => i.tax)))}`, amount: sum(invoices.map((i) => i.total)) },
    { key: 'receipts' as const, icon: <BadgeIndianRupee />, title: 'Receipts', sub: `${receipts.length} payment${receipts.length === 1 ? '' : 's'}${refunds.length ? ` · ${refunds.length} refund${refunds.length === 1 ? '' : 's'}` : ''}`, amount: sum(receipts.map((x) => x.amount)) },
    { key: 'expenses' as const, icon: <Wallet />, title: 'Paid expenses', sub: `${expenses.length} expense${expenses.length === 1 ? '' : 's'}`, amount: sum(expenses.map((e) => e.amount)) },
  ]
  const fields = featureByKey.accounting_export.config!.filter((f) => f.key !== 'patients' || (draft ?? cfg).party_mode === 'single')

  return (
    <div>
      <PageHeader title="Tally / Busy export" subtitle={`${clinicId === 'all' ? 'All branches' : clinics.find((c) => c.id === clinicId)?.name ?? ''} · ${p.range.label}`} />
      <div className="mb-3 overflow-x-auto"><PeriodPicker p={p} /></div>
      <div className="grid gap-3 md:grid-cols-3" data-acc-tiles>
        {tiles.map((t) => (
          <Card key={t.key} className={`p-4 ${inc[t.key] ? '' : 'opacity-60'}`}>
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/15 text-accent-text [&>svg]:size-5">{t.icon}</span>
              <div className="min-w-0 flex-1"><div className="font-medium">{t.title}</div><div className="truncate text-xs text-muted">{t.sub}</div></div>
              <Toggle label={`Include ${t.title}`} checked={inc[t.key]} onChange={(v) => setInc({ ...inc, [t.key]: v })} />
            </div>
            <div className="mt-3 text-xl font-medium num">{money(t.amount)}</div>
          </Card>
        ))}
      </div>
      <Card className="mt-3 flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1 text-sm text-ink-2">Download the file and give it to your accountant, or import it yourself. Draft and void invoices, deleted payments and unpaid expenses are left out.</div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<FileCode2 className="size-4" />} onClick={tally}>Tally (XML)</Button>
          <Button icon={<FileSpreadsheet className="size-4" />} onClick={busy}>Busy (CSV)</Button>
        </div>
      </Card>

      <div className="mt-3 grid gap-3 lg:grid-cols-[1.3fr_1fr]">
        <Card className="p-5" data-acc-ledgers>
          <div className="mb-3 flex items-center justify-between gap-2"><div className="font-medium">Ledger names</div>{draft && <Button size="sm" variant="primary" onClick={() => void saveLedgers()}>Save</Button>}</div>
          {can('settings.manage') ? <FieldGrid fields={fields} values={draft ?? cfg} onChange={(k, v) => setDraft({ ...(draft ?? cfg), [k]: v })} />
            : <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">{fields.filter((f) => f.type === 'text').map((f) => <div key={f.key}><dt className="text-xs text-muted">{f.label}</dt><dd>{String(cfg[f.key] || '—')}</dd></div>)}</dl>}
          <p className="mt-3 text-xs text-muted">Use the exact names from your Tally or Busy company. Expenses use their category as the ledger name (for example "Lab bills" or "Consultant fees").</p>
        </Card>
        <Card className="p-5 text-sm">
          <div className="mb-2 flex items-center gap-2 font-medium"><Download className="size-4 text-accent-text" />How to import</div>
          <div className="label mt-3">Tally Prime</div>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-ink-2"><li>Open the company and take a backup.</li><li>Gateway of Tally → Import → Transactions.</li><li>Choose the XML file and press Enter. Missing ledgers are created first.</li></ol>
          <div className="label mt-4">Busy</div>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-ink-2"><li>Transactions → Data Import → Vouchers from Excel/CSV.</li><li>Map the columns: Date, Vch Type, Vch No, Account Name, Dr/Cr, Debit, Credit, Narration.</li><li>Rows with the same Vch No form one voucher.</li></ol>
        </Card>
      </div>
    </div>
  )
}
