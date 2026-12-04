/* Permission keys + default role matrix. Roles are rows in the `roles` table, so every
   clinic can edit these or create custom roles in Settings → Roles & permissions. */

export const PERMISSION_GROUPS: { group: string; items: { key: string; label: string }[] }[] = [
  { group: 'Patients', items: [
    { key: 'patients.view', label: 'View patients' },
    { key: 'patients.edit', label: 'Create & edit patients' },
    { key: 'patients.delete', label: 'Delete patients' },
    { key: 'patients.export', label: 'Export patient data' },
  ] },
  { group: 'Appointments', items: [
    { key: 'appointments.view', label: 'View calendar' },
    { key: 'appointments.manage', label: 'Book, move & cancel' },
    { key: 'appointments.view_all', label: 'See all doctors (not only own)' },
    { key: 'queue.manage', label: 'Manage walk-in queue' },
  ] },
  { group: 'Clinical', items: [
    { key: 'clinical.view', label: 'View charts, notes & plans' },
    { key: 'clinical.edit', label: 'Chart, notes & treatment plans' },
    { key: 'rx.write', label: 'Write prescriptions' },
    { key: 'labs.manage', label: 'Lab orders' },
    { key: 'documents.manage', label: 'Upload documents & consents' },
  ] },
  { group: 'Billing', items: [
    { key: 'billing.view', label: 'View invoices & payments' },
    { key: 'revenue.view', label: 'See clinic revenue & outstanding dues (owners)' },
    { key: 'billing.manage', label: 'Create invoices & collect payments' },
    { key: 'billing.discount', label: 'Give discounts' },
    { key: 'billing.refund', label: 'Refund & void' },
    { key: 'billing.correct', label: 'Edit & delete invoices and payments (kept in audit log)' },
    { key: 'expenses.manage', label: 'Record expenses' },
    { key: 'expenses.approve', label: 'Approve expenses' },
  ] },
  { group: 'Operations', items: [
    { key: 'inventory.manage', label: 'Inventory & suppliers' },
    { key: 'comms.manage', label: 'Templates & automations' },
    { key: 'comms.send', label: 'Send messages' },
    { key: 'reports.view', label: 'Reports & analytics' },
    { key: 'reports.financial', label: 'Financial reports' },
  ] },
  { group: 'Administration', items: [
    { key: 'staff.manage', label: 'Staff & roles' },
    { key: 'attendance.manage', label: 'Mark staff attendance' },
    { key: 'settings.manage', label: 'Clinic settings & features' },
    { key: 'masters.manage', label: 'Treatments, medicines & masters' },
    { key: 'audit.view', label: 'Audit log' },
  ] },
]

export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key))

const p = (...k: string[]) => k
/** Shows as a doctor (calendar column, doctor pickers, clinic website): marked "sees patients" AND the role writes clinical
 *  notes or is the owner. Same rule as the DB trigger app.clinician_needs_clinical_role (0032). Unknown role: trust the flag. */
export const treatsPatients = (m: { is_clinician?: boolean | null }, role?: { key: string; permissions: string[] } | null) =>
  !!m.is_clinician && (!role || role.key === 'owner' || role.permissions.includes('clinical.edit'))

export const DEFAULT_ROLES: { key: string; name: string; description: string; color: string; permissions: string[] }[] = [
  { key: 'owner', name: 'Owner', description: 'Full access to every clinic and setting', color: 'lime', permissions: ALL_PERMISSIONS },
  { key: 'admin', name: 'Clinic admin', description: 'Runs day-to-day operations', color: 'sky',
    permissions: ALL_PERMISSIONS.filter((k) => !['billing.refund', 'billing.correct', 'revenue.view', 'audit.view'].includes(k)) },
  { key: 'doctor', name: 'Doctor', description: 'Clinical work, own schedule', color: 'mint', permissions: p(
    'patients.view', 'patients.edit', 'appointments.view', 'appointments.manage', 'queue.manage', 'clinical.view', 'clinical.edit', 'rx.write',
    'labs.manage', 'documents.manage', 'billing.view', 'comms.send', 'reports.view') },
  { key: 'receptionist', name: 'Front desk', description: 'Bookings, queue, billing', color: 'cream', permissions: p(
    'patients.view', 'patients.edit', 'appointments.view', 'appointments.manage', 'appointments.view_all', 'queue.manage',
    'billing.view', 'billing.manage', 'documents.manage', 'comms.send', 'clinical.view', 'attendance.manage') },
  { key: 'accountant', name: 'Accounts', description: 'Billing, expenses, finance reports', color: 'clay', permissions: p(
    'patients.view', 'billing.view', 'billing.manage', 'billing.discount', 'billing.refund', 'expenses.manage', 'expenses.approve',
    'reports.view', 'reports.financial', 'inventory.manage', 'comms.send') },
  { key: 'assistant', name: 'Assistant', description: 'Chairside support & inventory', color: 'violet', permissions: p(
    'patients.view', 'appointments.view', 'appointments.view_all', 'queue.manage', 'clinical.view', 'inventory.manage', 'labs.manage') },
]
