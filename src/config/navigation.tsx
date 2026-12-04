import type { ReactNode } from 'react'
import {
  LayoutGrid, CalendarDays, Users, ListOrdered, ReceiptIndianRupee, Wallet, Boxes, Beaker, MessagesSquare, BarChart3, Settings,
  Stethoscope, Pill, ShieldCheck, Building2, Megaphone, CreditCard, Activity,
  Printer, Plug, BellRing, Sparkles, Ticket, UserCheck, ClipboardList, QrCode, Smartphone, BriefcaseMedical, PartyPopper, FileSpreadsheet, Globe } from 'lucide-react'

export interface NavItem { to: string; label: string; icon: ReactNode; feature?: string; permission?: string; badge?: 'requests' | 'queue' | 'labs' | 'lowstock' | 'dues' }

export const STAFF_NAV: NavItem[] = [
  { to: '/app', label: 'Overview', icon: <LayoutGrid /> },
  { to: '/app/calendar', label: 'Calendar', icon: <CalendarDays />, feature: 'appointments', permission: 'appointments.view', badge: 'requests' },
  { to: '/app/queue', label: 'Queue', icon: <ListOrdered />, feature: 'queue', permission: 'queue.manage', badge: 'queue' },
  { to: '/app/patients', label: 'Patients', icon: <Users />, feature: 'patients', permission: 'patients.view' },
  { to: '/app/billing', label: 'Billing', icon: <ReceiptIndianRupee />, feature: 'billing', permission: 'billing.view', badge: 'dues' },
  { to: '/app/coupons', label: 'Coupons', icon: <Ticket />, feature: 'coupons', permission: 'billing.manage' },
  { to: '/app/expenses', label: 'Expenses', icon: <Wallet />, feature: 'expenses', permission: 'expenses.manage' },
  { to: '/app/staff', label: 'Staff', icon: <UserCheck />, feature: 'attendance', permission: 'attendance.manage' },
  { to: '/app/consultants', label: 'Consultants', icon: <BriefcaseMedical />, feature: 'consultants', permission: 'clinical.edit|appointments.manage|expenses.manage' },
  { to: '/app/labs', label: 'Lab work', icon: <Beaker />, feature: 'lab_orders', permission: 'labs.manage', badge: 'labs' },
  { to: '/app/inventory', label: 'Inventory', icon: <Boxes />, feature: 'inventory', permission: 'inventory.manage', badge: 'lowstock' },
  { to: '/app/messages', label: 'Messages', icon: <MessagesSquare />, feature: 'messaging', permission: 'comms.send' },
  { to: '/app/reports', label: 'Reports', icon: <BarChart3 />, feature: 'reports', permission: 'reports.view' },
]

export const SETTINGS_NAV: { to: string; label: string; icon: ReactNode; permission?: string; feature?: string; description: string }[] = [
  { to: '/app/settings', label: 'Clinic profile', icon: <Building2 />, permission: 'settings.manage', description: 'Name, branches, hours, numbering' },
  { to: '/app/settings/features', label: 'Features', icon: <Activity />, permission: 'settings.manage', description: 'Switch modules on/off & configure them' },
  { to: '/app/settings/branding', label: 'Branding & theme', icon: <LayoutGrid />, permission: 'settings.manage', description: 'Accent colour, dark/light, logo' },
  { to: '/app/settings/print', label: 'Prints & letterhead', icon: <Printer />, permission: 'settings.manage', description: 'Logo, A4 prescription & invoice layout' },
  { to: '/app/settings/portal', label: 'Patient portal', icon: <QrCode />, permission: 'settings.manage', feature: 'patient_portal', description: 'Clinic login link, QR & look' },
  { to: '/app/settings/team', label: 'Team', icon: <Users />, permission: 'staff.manage', description: 'Doctors & staff, branch access' },
  { to: '/app/settings/roles', label: 'Roles & permissions', icon: <ShieldCheck />, permission: 'staff.manage', description: 'Fine-grained access matrix' },
  { to: '/app/settings/treatments', label: 'Treatments & prices', icon: <Stethoscope />, permission: 'masters.manage', description: 'Your price list' },
  { to: '/app/settings/medicines', label: 'Medicines', icon: <Pill />, permission: 'masters.manage', feature: 'prescriptions', description: 'Rx master with defaults & alerts' },
  { to: '/app/settings/diagnoses', label: 'Diagnoses', icon: <ClipboardList />, permission: 'masters.manage', feature: 'prescriptions', description: 'Quick-pick diagnoses for prescriptions' },
  { to: '/app/settings/appointment-types', label: 'Appointment types', icon: <CalendarDays />, permission: 'masters.manage', description: 'Durations, colours, online booking' },
  { to: '/app/settings/chairs', label: 'Chairs & rooms', icon: <Settings />, permission: 'settings.manage', description: 'Operatories per branch' },
  { to: '/app/settings/declaration', label: 'Health declaration', icon: <ShieldCheck />, permission: 'masters.manage', feature: 'consents', description: 'Medical questions & consent at check-in' },
  { to: '/app/settings/consents', label: 'Consent forms', icon: <ShieldCheck />, permission: 'masters.manage', feature: 'consents', description: 'Templates patients sign' },
  { to: '/app/settings/payments', label: 'Online payments', icon: <CreditCard />, permission: 'settings.manage', feature: 'online_payments', description: 'Razorpay, Cashfree or Stripe keys' },
  { to: '/app/settings/messaging', label: 'Messaging API', icon: <Plug />, permission: 'settings.manage', feature: 'messaging', description: 'Connect your WhatsApp / SMS provider' },
  { to: '/app/settings/whatsapp', label: 'WhatsApp Business', icon: <Smartphone />, permission: 'settings.manage', feature: 'messaging', description: 'Connect your own number and get templates approved' },
  { to: '/app/settings/automations', label: 'Automations', icon: <BellRing />, permission: 'comms.manage', feature: 'automations', description: 'Reminders, recalls & follow-ups' },
  { to: '/app/settings/campaigns', label: 'Recall campaigns', icon: <PartyPopper />, permission: 'settings.manage', description: 'Check-ups, unfinished plans, birthdays, festivals' },
  { to: '/app/settings/templates', label: 'Message templates', icon: <MessagesSquare />, permission: 'comms.manage', feature: 'messaging', description: 'WhatsApp, SMS & email text' },
  { to: '/app/settings/accounting-export', label: 'Tally / Busy export', icon: <FileSpreadsheet />, permission: 'revenue.view|reports.financial', feature: 'accounting_export', description: 'Sales, receipts and expenses for your accountant' },
  { to: '/app/settings/website', label: 'Clinic website', icon: <Globe />, permission: 'settings.manage', feature: 'clinic_page', description: 'Your page on Google: timings, map, doctors, booking' },
  { to: '/app/settings/privacy', label: 'Privacy (DPDP)', icon: <ShieldCheck />, permission: 'settings.manage|patients.edit', feature: 'privacy', description: 'Notice, patient requests, breach log' },
  { to: '/app/settings/subscription', label: 'Plan & billing', icon: <CreditCard />, permission: 'settings.manage', description: 'Your DentoSys subscription' },
  { to: '/app/settings/audit', label: 'Audit log', icon: <ShieldCheck />, permission: 'audit.view', feature: 'audit_log', description: 'Who changed what' },
]

export const HQ_NAV: NavItem[] = [
  { to: '/hq', label: 'Overview', icon: <LayoutGrid /> },
  { to: '/hq/clinics', label: 'Organisations', icon: <Building2 /> },
  { to: '/hq/leads', label: 'Leads', icon: <Megaphone /> },
  { to: '/hq/ai', label: 'AI history', icon: <Sparkles /> },
  { to: '/hq/status', label: 'Status', icon: <Activity /> },
]
