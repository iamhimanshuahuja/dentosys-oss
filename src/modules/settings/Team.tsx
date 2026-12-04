import { useState } from 'react'
import { motion } from 'framer-motion'
import { Mail, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Membership, MemberPay } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { Avatar, Badge, Button, Card, PageHeader } from '@/components/ui/core'
import { SignaturePad } from '@/components/SignaturePad'
import { Drawer } from '@/components/ui/overlay'
import { Input, Label, MultiSelect, Select, Toggle, PhoneInput } from '@/components/ui/form'

export default function Team() {
  const { org, members, clinics, has } = useTenant()
  const roles = useList('roles').rows
  const R = useIndex(roles)
  // salary and commission live in member_pay (migration 0025), so only pay/finance roles can read them
  const pays = useList('member_pay').rows
  const PAY = Object.fromEntries(pays.map((p) => [p.member_id, p])) as Record<string, MemberPay>
  type PayEdit = { salary?: number | null; commission_pct?: number; payout_mode?: 'percent' | 'per_case'; per_case_fee?: number | null }
  type Edit = Partial<Membership> & PayEdit
  const [edit, setEdit] = useState<Edit | null>(null)
  const open = (m: Membership) => setEdit({ ...m, salary: PAY[m.id]?.salary ?? null, commission_pct: PAY[m.id]?.commission_pct ?? 0, payout_mode: PAY[m.id]?.payout_mode ?? 'percent', per_case_fee: PAY[m.id]?.per_case_fee ?? null })
  const savePay = async (memberId: string, pay: PayEdit) => {
    const cur = PAY[memberId]
    const next = { salary: pay.salary ?? null, commission_pct: Number(pay.commission_pct ?? 0), payout_mode: pay.payout_mode ?? 'percent', per_case_fee: pay.per_case_fee ?? null }
    if (cur) { if (cur.salary !== next.salary || Number(cur.commission_pct) !== next.commission_pct || (cur.payout_mode ?? 'percent') !== next.payout_mode || Number(cur.per_case_fee ?? 0) !== Number(next.per_case_fee ?? 0)) await db.table('member_pay').update(cur.id, next) }
    else if (next.salary != null || next.commission_pct || next.per_case_fee) await db.table('member_pay').insert({ org_id: org!.id, member_id: memberId, ...next })
  }
  /** Only roles that write clinical notes (or the owner) can "see patients" and appear on the calendar (DB trigger, 0032). */
  const clinicalRole = (roleId?: string) => { const r = roles.find((x) => x.id === roleId); return !!r && (r.key === 'owner' || r.permissions.includes('clinical.edit')) }
  const save = async () => {
    if (!edit?.full_name || !edit.role_id) return toast.error('Name and role are required')
    const { salary, commission_pct, payout_mode, per_case_fee, ...member } = { ...edit, ...(clinicalRole(edit.role_id) ? {} : { is_clinician: false, is_visiting: false }) }
    const pay = { salary, commission_pct, payout_mode, per_case_fee }
    if (member.id) { await db.table('memberships').update(member.id, member); await savePay(member.id, pay) }
    else {
      // invite: create profile placeholder; in Supabase this is an edge function that sends a magic-link invite
      if (db.name === 'demo') {
        const p = await db.table('profiles').insert({ full_name: edit.full_name, email: edit.email, phone: edit.phone })
        const m = await db.table('memberships').insert({ ...member, org_id: org!.id, user_id: p.id, is_active: true })
        await savePay(m.id, pay)
      } else {
        // Supabase: the member signs up with this email/phone and is linked automatically (see app.handle_new_user)
        if (!edit.email && !edit.phone) return toast.error('Add an email or mobile to invite')
        const m = await db.table('memberships').insert({ ...member, org_id: org!.id, user_id: null as unknown as string, is_active: true })
        await savePay(m.id, pay)
      }
      toast.success(db.name === 'demo' ? `Invite sent to ${edit.email ?? edit.phone}` : `${edit.full_name} added — ask them to sign up at /app/login with ${edit.email ?? edit.phone}`)
    }
    setEdit(null)
  }
  return (
    <div>
      <PageHeader title="Team" subtitle={`${members.length} people`} actions={<Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setEdit({ role_id: roles.find((r) => r.key === 'doctor')?.id, clinic_ids: null, is_active: true, is_clinician: true })}>Invite member</Button>} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {members.map((m, i) => (
          <motion.div key={m.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
            <Card hover className="cursor-pointer p-5" onClick={() => open(m)}>
              <div className="flex items-center gap-3"><Avatar name={m.full_name} size={44} color={m.color} /><div className="min-w-0 flex-1"><div className="truncate font-medium">{m.full_name}</div><div className="truncate text-sm text-muted">{m.title ?? R[m.role_id]?.name}</div></div>{!m.is_active && <Badge tone="rose">inactive</Badge>}</div>
              <div className="mt-4 flex flex-wrap gap-1.5"><Badge tone={(R[m.role_id]?.color as never) ?? 'neutral'}>{R[m.role_id]?.name}</Badge>{(m.clinic_ids ?? clinics.map((c) => c.id)).map((id) => <Badge key={id}>{clinics.find((c) => c.id === id)?.code ?? '—'}</Badge>)}{m.is_visiting && <Badge tone="violet" className="!normal-case">Visiting{PAY[m.id] ? ` · ${PAY[m.id].payout_mode === 'per_case' ? `₹${Number(PAY[m.id].per_case_fee ?? 0).toLocaleString('en-IN')}/case` : `${PAY[m.id].commission_pct}%`}` : ''}</Badge>}{!m.is_visiting && has('commissions') && Number(PAY[m.id]?.commission_pct ?? 0) > 0 && <Badge tone="cream">{PAY[m.id].commission_pct}% commission</Badge>}</div>
              <div className="mt-3 flex items-center gap-1.5 text-xs text-muted"><Mail className="size-3.5" />{m.email}</div>
            </Card>
          </motion.div>
        ))}
      </div>
      <Drawer open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit member' : 'Invite member'} footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={() => void save()}>{edit?.id ? 'Save' : 'Send invite'}</Button></>}>
        {edit && <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label required>Full name</Label><Input value={edit.full_name ?? ''} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></div>
          <div><Label>Email</Label><Input type="email" value={edit.email ?? ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} disabled={!!edit.id} /></div>
          <div><Label>Mobile</Label><PhoneInput value={edit.phone ?? ''} onChange={(v) => setEdit({ ...edit, phone: v })} /></div>
          <div><Label required>Role</Label><Select value={edit.role_id ?? ''} onChange={(e) => { const id = e.target.value; const r = roles.find((x) => x.id === id); setEdit({ ...edit, role_id: id, is_clinician: clinicalRole(id) && (r?.key === 'doctor' || !!edit.is_clinician) }) }} options={roles.map((r) => ({ value: r.id, label: r.name }))} /></div>
          <div><Label>Title</Label><Input value={edit.title ?? ''} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="Endodontist" /></div>
          <div><Label>Specialisation</Label><Input value={edit.specialization ?? ''} onChange={(e) => setEdit({ ...edit, specialization: e.target.value })} /></div>
          <div><Label>Registration no.</Label><Input value={edit.registration_no ?? ''} onChange={(e) => setEdit({ ...edit, registration_no: e.target.value })} /></div>
          <div className="sm:col-span-2"><Label>Qualifications (printed on Rx)</Label><Input value={edit.qualifications ?? ''} onChange={(e) => setEdit({ ...edit, qualifications: e.target.value })} placeholder="BDS, MDS (Prosthodontics)" /></div>
          {edit.is_clinician && <div className="sm:col-span-2"><Label>Signature</Label><SignaturePad value={edit.signature_url} onChange={(v) => setEdit({ ...edit, signature_url: v })} /></div>}
          {has('attendance') && <div><Label help="Paid as a Salaries expense from Staff → Salary">Monthly salary (₹)</Label><Input type="number" min={0} value={edit.salary ?? ''} onChange={(e) => setEdit({ ...edit, salary: e.target.value ? Number(e.target.value) : null })} /></div>}
          {has('commissions') && !edit.is_visiting && <div><Label>Commission %</Label><Input type="number" value={edit.commission_pct ?? 0} onChange={(e) => setEdit({ ...edit, commission_pct: Number(e.target.value) })} /></div>}
          {edit.is_visiting && has('consultants') && <div className="grid gap-3 rounded-2xl border hairline p-3 sm:col-span-2 sm:grid-cols-2">
            <div className="sm:col-span-2"><Label help="Used for each case you record for this consultant. Accounts can change it on a single case.">Consultant payout</Label>
              <div className="flex gap-1.5">{(['per_case', 'percent'] as const).map((m) => <button key={m} type="button" onClick={() => setEdit({ ...edit, payout_mode: m })} className={`rounded-full border px-3 py-1.5 text-xs ${edit.payout_mode === m ? 'border-transparent bg-accent text-accent-ink' : 'hairline text-muted'}`}>{m === 'per_case' ? 'Fixed fee per case' : '% of the fee charged'}</button>)}</div></div>
            {edit.payout_mode === 'per_case'
              ? <div><Label>Fee per case (₹)</Label><Input type="number" min={0} value={edit.per_case_fee ?? ''} onChange={(e) => setEdit({ ...edit, per_case_fee: e.target.value ? Number(e.target.value) : null })} placeholder="2500" /></div>
              : <div><Label>Payout %</Label><Input type="number" min={0} max={100} value={edit.commission_pct ?? 0} onChange={(e) => setEdit({ ...edit, commission_pct: Number(e.target.value) })} placeholder="40" /></div>}
          </div>}
          <div><Label>Calendar colour</Label><Input type="color" className="h-11 !p-1" value={edit.color ?? '#8DB0E3'} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></div>
          <div className="sm:col-span-2"><Label help="none selected = all branches">Branch access</Label><MultiSelect value={edit.clinic_ids ?? []} onChange={(v) => setEdit({ ...edit, clinic_ids: v.length ? v : null })} options={clinics.map((c) => ({ value: c.id, label: c.name }))} /></div>
          {clinicalRole(edit.role_id) && <div className="flex items-center justify-between rounded-xl border hairline px-3.5 py-2.5 sm:col-span-2"><span className="text-sm">Sees patients (shows on calendar as a doctor)</span><Toggle label="Sees patients" checked={!!edit.is_clinician} onChange={(v) => setEdit({ ...edit, is_clinician: v })} /></div>}
          {edit.is_clinician && has('consultants') && <div className="flex items-center justify-between rounded-xl border hairline px-3.5 py-2.5 sm:col-span-2"><span className="text-sm">Visiting consultant (on call, paid per case)</span><Toggle label="Visiting consultant" checked={!!edit.is_visiting} onChange={(v) => setEdit({ ...edit, is_visiting: v, payout_mode: edit.payout_mode ?? 'per_case' })} /></div>}
          <div className="flex items-center justify-between rounded-xl border hairline px-3.5 py-2.5 sm:col-span-2"><span className="text-sm">Active (can sign in)</span><Toggle label="Active" checked={edit.is_active !== false} onChange={(v) => setEdit({ ...edit, is_active: v })} /></div>
        </div>}
      </Drawer>
    </div>
  )
}
