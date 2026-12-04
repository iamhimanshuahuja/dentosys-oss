/* Medical alerts: the conditions that change how a dentist extracts, numbs or prescribes.
   Read from the patient's medical conditions and regular medicines (free text and tags), so "Sugar", "Type 2 DM",
   "Ecosprin 75" or "Acitrom" are caught as well as the standard tags. Allergies are shown separately and always first.
   Shown on the chart, the prescription (screen and print), the queue card and the dashboard's next patient. */
import type { Patient } from '@/data/types'

export type AlertKey = 'thinners' | 'diabetes' | 'bp' | 'cardiac' | 'pregnancy'
export interface MedicalAlert { key: AlertKey; label: string; tip: string }

const RULES: { key: AlertKey; label: string; tip: string; re: RegExp }[] = [
  { key: 'thinners', label: 'Blood thinner', re: /thinner|anticoag|antiplatelet|warfarin|acitrom|acenocoumarol|clopidogrel|clopilet|aspirin|ecosprin|apixaban|eliquis|rivaroxaban|xarelto|dabigatran|pradaxa|heparin|ticagrelor|prasugrel|bleeding disorder|haemophilia|hemophilia/i,
    tip: 'Bleeding risk. Check INR or ask the physician before extraction; use local haemostatics; avoid NSAIDs.' },
  { key: 'diabetes', label: 'Diabetes', re: /diabet|\bdm\b|sugar|insulin|metformin|glimepiride|gliclazide|glipizide|sitagliptin|vildagliptin|dapagliflozin|empagliflozin|teneligliptin/i,
    tip: 'Check sugar before surgery; slower healing and higher infection risk. Morning visits after a meal.' },
  { key: 'bp', label: 'High BP', re: /hypertens|blood pressure|\bbp\b|\bhtn\b|amlodipine|telmisartan|losartan|olmesartan|atenolol|metoprolol|ramipril|enalapril|cilnidipine/i,
    tip: 'Check BP before treatment; keep adrenaline in local anaesthetic to the minimum (about 2 cartridges).' },
  { key: 'cardiac', label: 'Heart condition', re: /cardiac|heart|angina|\bmi\b|stent|bypass|cabg|pacemaker|valve|arrhythm|nitrate|sorbitrate/i,
    tip: 'Limit adrenaline in local anaesthetic; check whether antibiotic cover is needed before invasive work.' },
  { key: 'pregnancy', label: 'Pregnant', re: /pregnan|expecting|trimester|gravida/i,
    tip: 'Avoid X-rays unless essential (with apron); lignocaine and paracetamol are fine; avoid NSAIDs and tetracyclines. Second trimester is safest.' },
]

/** The alerts that apply to this patient, most serious first. Allergies are not included (they have their own badge). */
export function medicalAlerts(p?: Partial<Pick<Patient, 'medical_conditions' | 'medications'>> | null): MedicalAlert[] {
  if (!p) return []
  const text = [...(p.medical_conditions ?? []), p.medications ?? ''].join(' · ')
  if (!text.trim()) return []
  return RULES.filter((r) => r.re.test(text)).map(({ key, label, tip }) => ({ key, label, tip }))
}

/* Medicines that clash with an alert. Matched on the medicine name (generic or brand) as written on the Rx. */
const NSAID = /ibuprofen|ibugesic|brufen|combiflam|ketorol|dynapar|nimulid|enzoflam|signoflam|flexon|diclofenac|voveran|aceclofenac|zerodol|hifenac|ketorolac|naproxen|nimesulide|nise|mefenamic|meftal|piroxicam|etoricoxib|aspirin|ecosprin/i
const ADRENALINE = /adrenaline|epinephrine|lignocaine with|lidocaine with|lox 2% adr|xylocaine with/i
const TETRA = /tetracycline|doxycycline|minocycline/i
const STEROID = /dexamethasone|prednisolone|methylpred|betamethasone|hydrocortisone/i

/** Warnings for the medicines on a prescription, given the patient's alerts. */
export function drugAlertWarnings(alerts: MedicalAlert[], medicineNames: string[]): string[] {
  const has = (k: AlertKey) => alerts.some((a) => a.key === k)
  const out: string[] = []
  for (const name of medicineNames) {
    if (!name) continue
    if (NSAID.test(name) && has('thinners')) out.push(`${name}: NSAIDs add to bleeding risk with a blood thinner. Prefer paracetamol.`)
    if (NSAID.test(name) && has('pregnancy')) out.push(`${name}: avoid NSAIDs in pregnancy. Prefer paracetamol.`)
    if (NSAID.test(name) && has('bp') && !has('thinners')) out.push(`${name}: NSAIDs can raise BP. Keep the course short.`)
    if (ADRENALINE.test(name) && (has('bp') || has('cardiac'))) out.push(`${name}: limit adrenaline for a patient with ${has('cardiac') ? 'a heart condition' : 'high BP'}.`)
    if (TETRA.test(name) && has('pregnancy')) out.push(`${name}: tetracyclines are not safe in pregnancy.`)
    if (STEROID.test(name) && has('diabetes')) out.push(`${name}: steroids raise blood sugar in a diabetic patient.`)
  }
  return [...new Set(out)]
}
