/* The clinic's privacy notice (DPDP Act 2023, section 5): what is collected, why, how long it is kept, the patient's
   rights, how to withdraw consent and whom to complain to. Shown on /privacy/<slug>, at registration and in the portal. */
import type { ConsentPurpose } from '@/data/types'

export const PURPOSES: { key: ConsentPurpose; label: string; body: string; required?: boolean }[] = [
  { key: 'treatment', label: 'Treatment and records', body: 'Your details, medical history, X-rays, notes and bills, used to treat you and keep the records the law asks for.', required: true },
  { key: 'reminders', label: 'Visit and bill messages', body: 'Appointment reminders, follow-ups, prescriptions and receipts on WhatsApp or SMS.' },
  { key: 'offers', label: 'Offers and greetings', body: 'Check-up offers, festival and birthday greetings. You can say no and still be treated.' },
]
export const purposeLabel = (k: string) => PURPOSES.find((p) => p.key === k)?.label ?? k

export interface PrivacyCfg { grievance_name?: string; grievance_email?: string; grievance_phone?: string; retention_years?: number; notice_version?: string; notice_extra?: string }

export function PrivacyNoticeBody({ clinic, phone, cfg, compact }: { clinic: string; phone?: string | null; cfg: PrivacyCfg; compact?: boolean }) {
  const years = Number(cfg.retention_years) || 3
  const contact = [cfg.grievance_name, cfg.grievance_email, cfg.grievance_phone || phone].filter(Boolean).join(' · ')
  const H = ({ children }: { children: React.ReactNode }) => <h3 className={compact ? 'mt-3 text-[13px] font-medium text-ink' : 'mt-5 font-medium text-ink'}>{children}</h3>
  return (
    <div className={compact ? 'text-[13px] leading-relaxed text-ink-2' : 'text-sm leading-relaxed text-ink-2'} data-privacy-notice>
      <p>{clinic} keeps your personal data to treat you. This notice explains what we keep, why, and what you can ask us to do with it, as the Digital Personal Data Protection Act, 2023 requires.</p>
      <H>What we keep</H>
      <p>Name, mobile, email, date of birth, address, emergency contact, medical history and allergies, dental chart, X-rays and photos, treatment notes, prescriptions, bills and payments, and the messages we send you.</p>
      <H>Why we keep it</H>
      <ul className="mt-1 list-disc space-y-1 pl-5">{PURPOSES.map((p) => <li key={p.key}><b className="font-medium text-ink">{p.label}{p.required ? '' : ' (optional)'}:</b> {p.body}</li>)}</ul>
      <H>How long we keep it</H>
      <p>Treatment records are kept for at least {years} years after your last visit, as medical rules require. Messages and optional data are deleted earlier when you ask.</p>
      <H>Who sees it</H>
      <p>Only the clinic's doctors and staff who need it. Our clinic software provider stores it securely for us and cannot use it for anything else. We never sell your data. We share it with a lab, insurer or another doctor only to treat you or when you ask.</p>
      <H>Your rights</H>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        <li>Get a summary of the data we hold about you.</li>
        <li>Ask us to correct or complete it.</li>
        <li>Ask us to erase it. We remove your personal details; treatment and bill records we must keep by law stay, without your name.</li>
        <li>Withdraw consent for messages or offers at any time. This does not affect treatment.</li>
        <li>Name someone to act for you if you cannot.</li>
      </ul>
      <H>How to withdraw or ask</H>
      <p>Use Privacy &amp; consent in the patient portal, tell the front desk, or write to the grievance contact below. We reply within 30 days.</p>
      <H>Complaints</H>
      <p>Grievance contact: {contact || `${clinic} front desk`}. If you are not satisfied with our reply, you can complain to the Data Protection Board of India.</p>
      {cfg.notice_extra && <><H>Also</H><p className="whitespace-pre-wrap">{cfg.notice_extra}</p></>}
      <p className={compact ? 'mt-3 text-[11px] text-muted' : 'mt-6 text-xs text-muted'}>Notice version {cfg.notice_version || '1'}</p>
    </div>
  )
}
