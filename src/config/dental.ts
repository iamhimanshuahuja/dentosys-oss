import type { ToothCondition } from '@/data/types'

/* FDI two-digit notation. Upper right → upper left, lower left → lower right (as seen facing patient). */
export const ADULT_UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28]
export const ADULT_LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]
export const CHILD_UPPER = [55, 54, 53, 52, 51, 61, 62, 63, 64, 65]
export const CHILD_LOWER = [85, 84, 83, 82, 81, 71, 72, 73, 74, 75]

/** FDI → Universal (1-32, A-T) */
export function toUniversal(fdi: number): string {
  const q = Math.floor(fdi / 10), n = fdi % 10
  if (q === 1) return String(9 - n)
  if (q === 2) return String(8 + n)
  if (q === 3) return String(25 - n)
  if (q === 4) return String(24 + n)
  const letters = 'ABCDEFGHIJKLMNOPQRST'
  if (q === 5) return letters[5 - n]
  if (q === 6) return letters[4 + n]
  if (q === 7) return letters[15 - n]
  if (q === 8) return letters[14 + n]
  return String(fdi)
}
export const toothLabel = (fdi: number, system: 'fdi' | 'universal' = 'fdi') => (system === 'fdi' ? String(fdi) : toUniversal(fdi))

export function toothType(fdi: number): 'molar' | 'premolar' | 'canine' | 'incisor' {
  const n = fdi % 10
  const primary = fdi >= 50
  if (primary) return n >= 4 ? 'molar' : n === 3 ? 'canine' : 'incisor'
  return n >= 6 ? 'molar' : n >= 4 ? 'premolar' : n === 3 ? 'canine' : 'incisor'
}

export function toothName(fdi: number) {
  const q = Math.floor(fdi / 10)
  const side = q === 1 || q === 4 || q === 5 || q === 8 ? 'right' : 'left'
  const arch = q === 1 || q === 2 || q === 5 || q === 6 ? 'Upper' : 'Lower'
  const n = fdi % 10
  const names = fdi >= 50
    ? ['', 'central incisor', 'lateral incisor', 'canine', 'first molar', 'second molar']
    : ['', 'central incisor', 'lateral incisor', 'canine', 'first premolar', 'second premolar', 'first molar', 'second molar', 'third molar']
  return `${arch} ${side} ${names[n]}${fdi >= 50 ? ' (primary)' : ''}`
}

export const CONDITIONS: { key: ToothCondition; label: string; color: string; short: string }[] = [
  { key: 'healthy', label: 'Healthy', color: '#9AA39C', short: '' },
  { key: 'caries', label: 'Caries', color: '#F4848C', short: 'C' },
  { key: 'filling', label: 'Filling', color: '#8DB0E3', short: 'F' },
  { key: 'root_canal', label: 'Root canal', color: '#E991A0', short: 'RCT' },
  { key: 'crown', label: 'Crown', color: '#E9D8A6', short: 'Cr' },
  { key: 'bridge', label: 'Bridge', color: '#D8C38B', short: 'Br' },
  { key: 'implant', label: 'Implant', color: '#7FE3C3', short: 'Im' },
  { key: 'veneer', label: 'Veneer', color: '#B9A3F7', short: 'V' },
  { key: 'missing', label: 'Missing', color: '#4B524D', short: 'M' },
  { key: 'extraction', label: 'Extraction needed', color: '#F59E86', short: 'X' },
  { key: 'fracture', label: 'Fracture', color: '#F2B36B', short: 'Fr' },
  { key: 'impacted', label: 'Impacted', color: '#C49A7A', short: 'Imp' },
  { key: 'mobility', label: 'Mobility', color: '#D2F26B', short: 'Mo' },
  { key: 'sensitivity', label: 'Sensitivity', color: '#A7D7F2', short: 'S' },
  { key: 'watch', label: 'Watch', color: '#C8CFC9', short: 'W' },
]
export const conditionByKey = Object.fromEntries(CONDITIONS.map((c) => [c.key, c])) as Record<ToothCondition, (typeof CONDITIONS)[number]>

export const TREATMENT_CATEGORIES = [
  'Consultation', 'Preventive', 'Restorative', 'Endodontics', 'Periodontics', 'Prosthodontics',
  'Oral surgery', 'Orthodontics', 'Implants', 'Cosmetic', 'Pediatric', 'Radiology',
]

/** Default treatment catalogue seeded for every new clinic (INR). */
export const DEFAULT_TREATMENTS: { code: string; name: string; category: string; price: number; duration: number; per_tooth: boolean }[] = [
  { code: 'CON', name: 'Consultation', category: 'Consultation', price: 500, duration: 15, per_tooth: false },
  { code: 'CON-F', name: 'Follow-up consultation', category: 'Consultation', price: 300, duration: 15, per_tooth: false },
  { code: 'XR-IOPA', name: 'IOPA X-ray', category: 'Radiology', price: 250, duration: 10, per_tooth: true },
  { code: 'XR-OPG', name: 'OPG (full mouth X-ray)', category: 'Radiology', price: 800, duration: 15, per_tooth: false },
  { code: 'SC', name: 'Scaling & polishing', category: 'Preventive', price: 1500, duration: 30, per_tooth: false },
  { code: 'FL', name: 'Fluoride application', category: 'Preventive', price: 800, duration: 20, per_tooth: false },
  { code: 'PFS', name: 'Pit & fissure sealant', category: 'Preventive', price: 700, duration: 20, per_tooth: true },
  { code: 'GIC', name: 'GIC filling', category: 'Restorative', price: 900, duration: 30, per_tooth: true },
  { code: 'CMP', name: 'Composite filling', category: 'Restorative', price: 1800, duration: 40, per_tooth: true },
  { code: 'RCT-A', name: 'Root canal — anterior', category: 'Endodontics', price: 4500, duration: 60, per_tooth: true },
  { code: 'RCT-P', name: 'Root canal — premolar', category: 'Endodontics', price: 5500, duration: 60, per_tooth: true },
  { code: 'RCT-M', name: 'Root canal — molar', category: 'Endodontics', price: 7000, duration: 75, per_tooth: true },
  { code: 'RRCT', name: 'Re-RCT', category: 'Endodontics', price: 8500, duration: 90, per_tooth: true },
  { code: 'CR-PFM', name: 'PFM crown', category: 'Prosthodontics', price: 5500, duration: 45, per_tooth: true },
  { code: 'CR-ZR', name: 'Zirconia crown', category: 'Prosthodontics', price: 12000, duration: 45, per_tooth: true },
  { code: 'CR-EMX', name: 'E-max crown', category: 'Prosthodontics', price: 16000, duration: 45, per_tooth: true },
  { code: 'DEN-C', name: 'Complete denture (per arch)', category: 'Prosthodontics', price: 15000, duration: 45, per_tooth: false },
  { code: 'EXT', name: 'Simple extraction', category: 'Oral surgery', price: 1200, duration: 30, per_tooth: true },
  { code: 'EXT-S', name: 'Surgical extraction', category: 'Oral surgery', price: 3500, duration: 45, per_tooth: true },
  { code: 'EXT-W', name: 'Impacted wisdom tooth removal', category: 'Oral surgery', price: 6500, duration: 60, per_tooth: true },
  { code: 'PER-C', name: 'Deep cleaning (per quadrant)', category: 'Periodontics', price: 2500, duration: 40, per_tooth: false },
  { code: 'PER-F', name: 'Flap surgery (per quadrant)', category: 'Periodontics', price: 9000, duration: 75, per_tooth: false },
  { code: 'IMP', name: 'Dental implant (with crown)', category: 'Implants', price: 32000, duration: 90, per_tooth: true },
  { code: 'ORT-M', name: 'Metal braces (full)', category: 'Orthodontics', price: 35000, duration: 60, per_tooth: false },
  { code: 'ORT-C', name: 'Ceramic braces (full)', category: 'Orthodontics', price: 50000, duration: 60, per_tooth: false },
  { code: 'ORT-A', name: 'Clear aligners (full)', category: 'Orthodontics', price: 150000, duration: 45, per_tooth: false },
  { code: 'ORT-R', name: 'Ortho adjustment visit', category: 'Orthodontics', price: 1000, duration: 20, per_tooth: false },
  { code: 'BL', name: 'Teeth whitening (in-office)', category: 'Cosmetic', price: 9000, duration: 60, per_tooth: false },
  { code: 'VEN', name: 'Composite veneer', category: 'Cosmetic', price: 6000, duration: 45, per_tooth: true },
  { code: 'PED-P', name: 'Pulpectomy (primary tooth)', category: 'Pediatric', price: 3000, duration: 40, per_tooth: true },
  { code: 'PED-SSC', name: 'Stainless steel crown (child)', category: 'Pediatric', price: 2500, duration: 30, per_tooth: true },
]

export const DEFAULT_MEDICINES = [
  { name: 'Amoxicillin', generic: 'Amoxicillin', form: 'capsule', strength: '500 mg', default_dose: '1 cap', default_frequency: 'TDS (1-1-1)', default_duration: '5 days', contraindications: ['penicillin'] },
  { name: 'Augmentin 625', generic: 'Amoxicillin + Clavulanic acid', form: 'tablet', strength: '625 mg', default_dose: '1 tab', default_frequency: 'BD (1-0-1)', default_duration: '5 days', contraindications: ['penicillin'] },
  { name: 'Metrogyl 400', generic: 'Metronidazole', form: 'tablet', strength: '400 mg', default_dose: '1 tab', default_frequency: 'TDS (1-1-1)', default_duration: '5 days', contraindications: ['metronidazole', 'alcohol'] },
  { name: 'Azithral 500', generic: 'Azithromycin', form: 'tablet', strength: '500 mg', default_dose: '1 tab', default_frequency: 'OD (1-0-0)', default_duration: '3 days', contraindications: ['macrolide'] },
  { name: 'Zerodol-SP', generic: 'Aceclofenac + Paracetamol + Serratiopeptidase', form: 'tablet', strength: '', default_dose: '1 tab', default_frequency: 'BD (1-0-1)', default_duration: '3 days', contraindications: ['nsaid', 'aspirin', 'ulcer'] },
  { name: 'Ketorol DT', generic: 'Ketorolac', form: 'tablet', strength: '10 mg', default_dose: '1 tab', default_frequency: 'SOS', default_duration: '3 days', contraindications: ['nsaid', 'aspirin', 'ulcer', 'kidney'] },
  { name: 'Dolo 650', generic: 'Paracetamol', form: 'tablet', strength: '650 mg', default_dose: '1 tab', default_frequency: 'SOS', default_duration: '3 days', contraindications: ['liver'] },
  { name: 'Ibugesic 400', generic: 'Ibuprofen', form: 'tablet', strength: '400 mg', default_dose: '1 tab', default_frequency: 'TDS (1-1-1)', default_duration: '3 days', contraindications: ['nsaid', 'aspirin', 'ulcer', 'asthma'] },
  { name: 'Pan 40', generic: 'Pantoprazole', form: 'tablet', strength: '40 mg', default_dose: '1 tab', default_frequency: 'OD before breakfast', default_duration: '5 days', contraindications: [] },
  { name: 'Hexidine', generic: 'Chlorhexidine 0.2%', form: 'mouthwash', strength: '0.2%', default_dose: '10 ml', default_frequency: 'BD', default_duration: '7 days', contraindications: ['chlorhexidine'] },
  { name: 'Metrohex gel', generic: 'Metronidazole + Chlorhexidine', form: 'gel', strength: '', default_dose: 'Apply', default_frequency: 'TDS', default_duration: '5 days', contraindications: ['metronidazole'] },
  { name: 'Sensodyne Repair', generic: 'Novamin toothpaste', form: 'other', strength: '', default_dose: 'Brush', default_frequency: 'BD', default_duration: '1 month', contraindications: [] },
  { name: 'Mucopain gel', generic: 'Benzocaine', form: 'gel', strength: '', default_dose: 'Apply', default_frequency: 'TDS', default_duration: '5 days', contraindications: ['benzocaine'] },
  { name: 'Clindamycin', generic: 'Clindamycin', form: 'capsule', strength: '300 mg', default_dose: '1 cap', default_frequency: 'TDS (1-1-1)', default_duration: '5 days', contraindications: ['clindamycin'] },
]

/** Quick-pick diagnoses every clinic starts with (Settings → Diagnoses lets each clinic edit, hide or restore them). */
export const DEFAULT_DIAGNOSES = [
  'Irreversible pulpitis',
  'Reversible pulpitis',
  'Acute apical periodontitis',
  'Chronic apical periodontitis',
  'Acute dento-alveolar abscess',
  'Pericoronitis',
  'Dental caries',
  'Gingivitis',
  'Chronic periodontitis',
  'Dentinal hypersensitivity',
  'Post-extraction socket infection',
  'Aphthous ulcer',
  'Fractured tooth',
  'Impacted tooth',
]

export const PRESET_RX_ADVICE = [
  'Avoid hot food for 2 hours after the procedure.',
  'Do not rinse vigorously for 24 hours.',
  'Apply ice pack externally for 10 minutes every hour on the first day.',
  'Brush twice daily with a soft brush; floss once daily.',
  'Avoid chewing hard food on the treated side until the crown is placed.',
]
