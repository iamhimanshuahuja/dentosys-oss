import { lazy as reactLazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { ErrorBoundary, isChunkError, reloadOnceForChunk } from '@/components/ErrorBoundary'

/** lazy() that retries once, then reloads once, when a chunk is missing (typical right after a deploy). */
function lazy<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return reactLazy(() =>
    load().catch(async (e) => {
      if (!isChunkError(e)) throw e
      await new Promise((r) => setTimeout(r, 400))
      try { return await load() } catch (e2) {
        if (reloadOnceForChunk()) return new Promise<never>(() => {}) // page is reloading
        throw e2
      }
    }),
  )
}
import { Navigate, Route, Routes, useLocation, Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useSession } from '@/app/session'
import { useTenant } from '@/app/tenant'
import { AppShell } from '@/components/layout/AppShell'
import { LogoMark } from '@/components/ui/Logo'
import { EmptyState } from '@/components/ui/core'
import { Lock } from 'lucide-react'
import { EntityPage } from '@/components/crud/EntityPage'
import { appointmentTypesEntity, chairsEntity, consentTemplatesEntity, inventoryEntity, suppliersEntity, templatesEntity, treatmentsEntity, clinicsEntity } from '@/config/entities'
import { LegacyLook } from '@/app/LegacyLook'

const Login = lazy(() => import('@/modules/auth/Login'))
const Onboarding = lazy(() => import('@/modules/auth/Onboarding'))
const Dashboard = lazy(() => import('@/modules/dashboard/Dashboard'))
const Calendar = lazy(() => import('@/modules/appointments/Calendar'))
const Queue = lazy(() => import('@/modules/appointments/Queue'))
const QueueDisplay = lazy(() => import('@/modules/appointments/QueueDisplay'))
const Patients = lazy(() => import('@/modules/patients/Patients'))
const PatientDetail = lazy(() => import('@/modules/patients/PatientDetail'))
const Billing = lazy(() => import('@/modules/billing/Billing'))
const InvoiceEditor = lazy(() => import('@/modules/billing/InvoiceEditor'))
const InvoiceView = lazy(() => import('@/modules/billing/InvoiceView'))
const Messages = lazy(() => import('@/modules/comms/Messages'))
const Automations = lazy(() => import('@/modules/comms/Automations'))
const Campaigns = lazy(() => import('@/modules/comms/Campaigns'))
const AccountingExport = lazy(() => import('@/modules/settings/AccountingExport'))
const MessagingSettings = lazy(() => import('@/modules/comms/MessagingSettings'))
const PaymentSettings = lazy(() => import('@/modules/settings/PaymentSettings'))
const LabWorkPage = lazy(() => import('@/modules/labs/LabWorkPage').then((m) => ({ default: m.LabWorkPage })))
const Consultants = lazy(() => import('@/modules/consultants/Consultants'))
const MedicinesPage = lazy(() => import('@/modules/settings/MedicinesPage').then((m) => ({ default: m.MedicinesPage })))
const Reports = lazy(() => import('@/modules/reports/Reports'))
const SettingsLayout = lazy(() => import('@/modules/settings/SettingsLayout'))
const ClinicSettings = lazy(() => import('@/modules/settings/ClinicSettings'))
const FeatureSettings = lazy(() => import('@/modules/settings/FeatureSettings'))
const Branding = lazy(() => import('@/modules/settings/Branding'))
const PrintSettings = lazy(() => import('@/modules/settings/PrintSettings'))
const Team = lazy(() => import('@/modules/settings/Team'))
const Roles = lazy(() => import('@/modules/settings/Roles'))
const Subscription = lazy(() => import('@/modules/settings/Subscription'))
const AuditLog = lazy(() => import('@/modules/settings/AuditLog'))
const Profile = lazy(() => import('@/modules/settings/Profile'))
const Portal = lazy(() => import('@/modules/portal/Portal'))
const PortalDoc = lazy(() => import('@/modules/portal/PortalDoc'))
const PortalLogin = lazy(() => import('@/modules/portal/PortalLogin'))
const PortalSettings = lazy(() => import('@/modules/settings/PortalSettings'))
const WhatsAppBusiness = lazy(() => import('@/modules/comms/WhatsAppBusiness'))
const PublicBooking = lazy(() => import('@/modules/public/PublicBooking'))
const HQ = lazy(() => import('@/modules/hq/HQ'))
const HQOrgs = lazy(() => import('@/modules/hq/HQOrgs'))
const HQShell = lazy(() => import('@/modules/hq/HQShell'))
const HQLeads = lazy(() => import('@/modules/hq/HQLeads'))
const HQAi = lazy(() => import('@/modules/hq/HQAi'))
const HQAccount = lazy(() => import('@/modules/hq/HQAccount'))
const ExpensesPage = lazy(() => import('@/modules/expenses/ExpensesPage'))
const Staff = lazy(() => import('@/modules/staff/Staff'))
const HQStatus = lazy(() => import('@/modules/hq/HQStatus'))
const StatusPage = lazy(() => import('@/modules/public/StatusPage'))
const PrivacyNoticePage = lazy(() => import('@/modules/public/PrivacyNoticePage'))
const PrivacySettings = lazy(() => import('@/modules/settings/PrivacySettings'))
const ClinicSitePage = lazy(() => import('@/modules/public/ClinicSitePage'))
const ClinicWebsite = lazy(() => import('@/modules/settings/ClinicWebsite'))
const Coupons = lazy(() => import('@/modules/coupons/Coupons'))
const DeclarationSettings = lazy(() => import('@/modules/settings/DeclarationSettings'))
const DiagnosisSettings = lazy(() => import('@/modules/settings/DiagnosisSettings'))
const ResetPassword = lazy(() => import('@/modules/auth/ResetPassword'))
const PrintPage = lazy(() => import('@/modules/print/PrintPage'))
const PublicDoc = lazy(() => import('@/modules/print/PublicDoc'))
const ConfirmAppointment = lazy(() => import('@/modules/public/ConfirmAppointment'))
const SelfCheckIn = lazy(() => import('@/modules/public/SelfCheckIn'))

export function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="app-backdrop" />
      <motion.div animate={{ scale: [1, 1.08, 1], rotate: [0, -4, 0] }} transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}><LogoMark size={52} /></motion.div>
    </div>
  )
}

function RequireStaff({ children }: { children: ReactNode }) {
  const { session, loading } = useSession()
  const { ready, persona } = useTenant()
  const loc = useLocation()
  if (loading || (session && !ready)) return <Splash />
  if (!session) return <Navigate to="/app/login" state={{ from: loc.pathname }} replace />
  if (persona === 'patient') return <Navigate to="/portal" replace />
  if (persona === 'superadmin') return <Navigate to="/hq" replace />
  if (persona === 'none') return <Navigate to="/app/onboarding" replace />
  return <>{children}</>
}

/** Hides a route when its feature is off or the user lacks permission. */
function Gate({ feature, permission, children }: { feature?: string; permission?: string; children: ReactNode }) {
  const { has, can } = useTenant()
  if (feature && !has(feature)) return <EmptyState icon={<Lock />} title="This feature is switched off" body="An admin can enable it in Settings → Features (or upgrade your plan)." />
  if (permission && !can(permission)) return <EmptyState icon={<Lock />} title="You don't have access" body="Ask your clinic admin to update your role." />
  return <>{children}</>
}

export function App() {
  const { pathname } = useLocation()
  return (
    <ErrorBoundary resetKey={pathname}>
    <Suspense fallback={<Splash />}>
      <Routes>
        <Route path="/" element={<Navigate to="/app" replace />} />
        <Route path="/app/login" element={<Login />} />
        <Route path="/app/onboarding" element={<Onboarding />} />
        <Route path="/app/reset-password" element={<ResetPassword />} />
        <Route path="/book/:slug" element={<LegacyLook><PublicBooking /></LegacyLook>} />
        <Route path="/display/:clinicId" element={<QueueDisplay />} />
        <Route path="/d/:kind/:token" element={<PublicDoc />} />
        <Route path="/c/:token" element={<ConfirmAppointment />} />
        <Route path="/checkin/:clinicId" element={<SelfCheckIn />} />
        <Route path="/status" element={<StatusPage />} />
        <Route path="/privacy/:slug" element={<PrivacyNoticePage />} />
        <Route path="/clinic/:slug/:branch?" element={<ClinicSitePage />} />
        <Route path="/app/print/:kind/:id" element={<RequireStaff><PrintPage /></RequireStaff>} />
        <Route path="/p/:key" element={<PortalLogin />} />
        <Route path="/portal/doc/:kind/:id" element={<PortalDoc />} />
        <Route path="/portal/*" element={<Portal />} />
        <Route path="/hq" element={<HQShell />}>
          <Route index element={<HQ />} />
          <Route path="clinics" element={<HQOrgs />} />
          <Route path="leads" element={<HQLeads />} />
          <Route path="ai" element={<HQAi />} />
          <Route path="status" element={<HQStatus />} />
          <Route path="account" element={<HQAccount />} />
        </Route>
        <Route path="/app" element={<RequireStaff><AppShell /></RequireStaff>}>
          <Route index element={<Dashboard />} />
          <Route path="calendar" element={<Gate feature="appointments" permission="appointments.view"><Calendar /></Gate>} />
          <Route path="queue" element={<Gate feature="queue" permission="queue.manage"><Queue /></Gate>} />
          <Route path="patients" element={<Gate permission="patients.view"><Patients /></Gate>} />
          <Route path="patients/:id/*" element={<Gate permission="patients.view"><PatientDetail /></Gate>} />
          <Route path="billing" element={<Gate feature="billing" permission="billing.view"><Billing /></Gate>} />
          <Route path="billing/new" element={<Gate feature="billing" permission="billing.manage"><InvoiceEditor /></Gate>} />
          <Route path="billing/:id" element={<Gate feature="billing" permission="billing.view"><InvoiceView /></Gate>} />
          <Route path="billing/:id/edit" element={<Gate feature="billing" permission="billing.manage"><InvoiceEditor /></Gate>} />
          <Route path="staff" element={<Gate feature="attendance" permission="attendance.manage"><Staff /></Gate>} />
          <Route path="coupons" element={<Gate feature="coupons" permission="billing.manage"><Coupons /></Gate>} />
          <Route path="consultants" element={<Gate feature="consultants" permission="clinical.edit|appointments.manage|expenses.manage"><Consultants /></Gate>} />
          <Route path="expenses" element={<Gate feature="expenses" permission="expenses.manage"><ExpensesPage /></Gate>} />
          <Route path="labs" element={<Gate feature="lab_orders" permission="labs.manage"><LabWorkPage /></Gate>} />
          <Route path="inventory" element={<Gate feature="inventory" permission="inventory.manage"><EntityPage def={inventoryEntity} headerExtra={<Link to="/app/inventory/suppliers" className="rounded-full px-3 py-1.5 text-sm text-ink-2 hover:text-ink">Suppliers →</Link>} /></Gate>} />
          <Route path="inventory/suppliers" element={<Gate feature="inventory" permission="inventory.manage"><EntityPage def={suppliersEntity} /></Gate>} />
          <Route path="messages" element={<Gate feature="messaging" permission="comms.send"><Messages /></Gate>} />
          <Route path="reports" element={<Gate feature="reports" permission="reports.view"><Reports /></Gate>} />
          <Route path="profile" element={<Profile />} />
          <Route path="settings" element={<SettingsLayout />}>
            <Route index element={<Gate permission="settings.manage"><ClinicSettings /></Gate>} />
            <Route path="branches" element={<Gate permission="settings.manage"><EntityPage def={clinicsEntity} /></Gate>} />
            <Route path="features" element={<Gate permission="settings.manage"><FeatureSettings /></Gate>} />
            <Route path="branding" element={<Gate permission="settings.manage"><Branding /></Gate>} />
            <Route path="print" element={<Gate permission="settings.manage"><PrintSettings /></Gate>} />
            <Route path="portal" element={<Gate feature="patient_portal" permission="settings.manage"><PortalSettings /></Gate>} />
            <Route path="team" element={<Gate permission="staff.manage"><Team /></Gate>} />
            <Route path="roles" element={<Gate permission="staff.manage"><Roles /></Gate>} />
            <Route path="treatments" element={<Gate permission="masters.manage"><EntityPage def={treatmentsEntity} /></Gate>} />
            <Route path="medicines" element={<Gate feature="prescriptions" permission="masters.manage"><MedicinesPage /></Gate>} />
            <Route path="diagnoses" element={<Gate feature="prescriptions" permission="masters.manage"><DiagnosisSettings /></Gate>} />
            <Route path="appointment-types" element={<Gate permission="masters.manage"><EntityPage def={appointmentTypesEntity} /></Gate>} />
            <Route path="chairs" element={<Gate permission="settings.manage"><EntityPage def={chairsEntity} /></Gate>} />
            <Route path="declaration" element={<Gate feature="consents" permission="masters.manage"><DeclarationSettings /></Gate>} />
            <Route path="consents" element={<Gate feature="consents" permission="masters.manage"><EntityPage def={consentTemplatesEntity} /></Gate>} />
            <Route path="templates" element={<Gate feature="messaging" permission="comms.manage"><EntityPage def={templatesEntity} /></Gate>} />
            <Route path="payments" element={<Gate feature="online_payments" permission="settings.manage"><PaymentSettings /></Gate>} />
            <Route path="messaging" element={<Gate feature="messaging" permission="settings.manage"><MessagingSettings /></Gate>} />
            <Route path="whatsapp" element={<Gate feature="messaging" permission="settings.manage"><WhatsAppBusiness /></Gate>} />
            <Route path="automations" element={<Gate feature="automations" permission="comms.manage"><Automations /></Gate>} />
            <Route path="campaigns" element={<Gate permission="settings.manage"><Campaigns /></Gate>} />
            <Route path="accounting-export" element={<Gate feature="accounting_export" permission="revenue.view|reports.financial"><AccountingExport /></Gate>} />
            <Route path="website" element={<Gate feature="clinic_page" permission="settings.manage"><ClinicWebsite /></Gate>} />
            <Route path="privacy" element={<Gate feature="privacy" permission="settings.manage|patients.edit"><PrivacySettings /></Gate>} />
            <Route path="subscription" element={<Gate permission="settings.manage"><Subscription /></Gate>} />
            <Route path="audit" element={<Gate feature="audit_log" permission="audit.view"><AuditLog /></Gate>} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    </Suspense>
    </ErrorBoundary>
  )
}
