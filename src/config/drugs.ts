/* Preloaded Indian drug master for dental practice: brand name, generic (composition), form and usual adult dosing.
   Imported into the clinic's Medicines on request (Settings → Medicines → Add Indian drug list). The doctor checks
   every dose for the patient in front of them; these are starting points, not advice. */
import type { Medicine, RxItem } from '@/data/types'

export type Drug = Pick<Medicine, 'name' | 'generic' | 'form' | 'strength' | 'default_dose' | 'default_frequency' | 'default_duration' | 'instructions' | 'contraindications'> & { timing?: string; group: string }

const d = (group: string, name: string, generic: string, form: Medicine['form'], strength: string, dose: string, frequency: string, duration: string, timing = 'After food', contraindications: string[] = [], instructions?: string): Drug =>
  ({ group, name, generic, form, strength, default_dose: dose, default_frequency: frequency, default_duration: duration, timing, contraindications, instructions })

export const INDIAN_DRUGS: Drug[] = [
  // Antibiotics
  d('Antibiotic', 'Augmentin 625 Duo', 'Amoxicillin 500 mg + Clavulanic acid 125 mg', 'tablet', '625 mg', '1 tab', '1-0-1', '5 days', 'After food', ['penicillin']),
  d('Antibiotic', 'Moxikind-CV 625', 'Amoxicillin 500 mg + Clavulanic acid 125 mg', 'tablet', '625 mg', '1 tab', '1-0-1', '5 days', 'After food', ['penicillin']),
  d('Antibiotic', 'Mox 500', 'Amoxicillin 500 mg', 'capsule', '500 mg', '1 cap', '1-1-1', '5 days', 'After food', ['penicillin']),
  d('Antibiotic', 'Novamox 500', 'Amoxicillin 500 mg', 'capsule', '500 mg', '1 cap', '1-1-1', '5 days', 'After food', ['penicillin']),
  d('Antibiotic', 'Metrogyl 400', 'Metronidazole 400 mg', 'tablet', '400 mg', '1 tab', '1-1-1', '5 days', 'After food', ['pregnancy', 'alcohol'], 'No alcohol during the course and for 2 days after'),
  d('Antibiotic', 'Flagyl 400', 'Metronidazole 400 mg', 'tablet', '400 mg', '1 tab', '1-1-1', '5 days', 'After food', ['pregnancy', 'alcohol'], 'No alcohol during the course and for 2 days after'),
  d('Antibiotic', 'Azithral 500', 'Azithromycin 500 mg', 'tablet', '500 mg', '1 tab', '1-0-0', '3 days', 'Before food'),
  d('Antibiotic', 'Dalacin C 300', 'Clindamycin 300 mg', 'capsule', '300 mg', '1 cap', '1-1-1', '5 days', 'After food', [], 'For patients allergic to penicillin'),
  d('Antibiotic', 'Taxim-O 200', 'Cefixime 200 mg', 'tablet', '200 mg', '1 tab', '1-0-1', '5 days'),
  d('Antibiotic', 'Doxy-1 L-DR Forte', 'Doxycycline 100 mg + Lactic acid bacillus', 'capsule', '100 mg', '1 cap', '1-0-0', '7 days', 'After food', ['pregnancy']),
  d('Antibiotic', 'Augmentin DDS syrup', 'Amoxicillin 400 mg + Clavulanic acid 57 mg per 5 ml', 'syrup', '457 mg/5 ml', 'As per weight', '1-0-1', '5 days', 'After food', ['penicillin']),
  // Pain and swelling
  d('Painkiller', 'Dolo 650', 'Paracetamol 650 mg', 'tablet', '650 mg', '1 tab', '1-1-1', '3 days', 'After food', [], 'Only if pain'),
  d('Painkiller', 'Calpol 650', 'Paracetamol 650 mg', 'tablet', '650 mg', '1 tab', '1-1-1', '3 days'),
  d('Painkiller', 'Zerodol-P', 'Aceclofenac 100 mg + Paracetamol 325 mg', 'tablet', '100/325 mg', '1 tab', '1-0-1', '3 days', 'After food', ['nsaid', 'peptic ulcer', 'kidney']),
  d('Painkiller', 'Zerodol-SP', 'Aceclofenac 100 mg + Paracetamol 325 mg + Serratiopeptidase 15 mg', 'tablet', '100/325/15 mg', '1 tab', '1-0-1', '3 days', 'After food', ['nsaid', 'peptic ulcer', 'kidney']),
  d('Painkiller', 'Hifenac-P', 'Aceclofenac 100 mg + Paracetamol 325 mg', 'tablet', '100/325 mg', '1 tab', '1-0-1', '3 days', 'After food', ['nsaid', 'peptic ulcer']),
  d('Painkiller', 'Ketorol DT', 'Ketorolac 10 mg', 'tablet', '10 mg', '1 tab', 'SOS', '3 days', 'After food', ['nsaid', 'peptic ulcer', 'kidney', 'pregnancy'], 'Not more than 3 tablets a day'),
  d('Painkiller', 'Combiflam', 'Ibuprofen 400 mg + Paracetamol 325 mg', 'tablet', '400/325 mg', '1 tab', '1-0-1', '3 days', 'After food', ['nsaid', 'asthma', 'peptic ulcer']),
  d('Painkiller', 'Brufen 400', 'Ibuprofen 400 mg', 'tablet', '400 mg', '1 tab', '1-0-1', '3 days', 'After food', ['nsaid', 'asthma', 'peptic ulcer']),
  d('Painkiller', 'Enzoflam', 'Diclofenac 50 mg + Paracetamol 325 mg + Serratiopeptidase 15 mg', 'tablet', '50/325/15 mg', '1 tab', '1-0-1', '3 days', 'After food', ['nsaid', 'peptic ulcer']),
  d('Painkiller', 'Ultracet', 'Tramadol 37.5 mg + Paracetamol 325 mg', 'tablet', '37.5/325 mg', '1 tab', 'SOS', '3 days', 'After food', [], 'May cause drowsiness. Do not drive.'),
  d('Painkiller', 'Calpol 250 suspension', 'Paracetamol 250 mg per 5 ml', 'syrup', '250 mg/5 ml', 'As per weight', '1-1-1', '3 days'),
  d('Painkiller', 'Ibugesic suspension', 'Ibuprofen 100 mg per 5 ml', 'syrup', '100 mg/5 ml', 'As per weight', '1-0-1', '3 days', 'After food', ['nsaid', 'asthma']),
  d('Painkiller', 'Chymoral Forte', 'Trypsin + Chymotrypsin', 'tablet', '100000 AU', '1 tab', '1-1-1', '5 days', 'Before food'),
  // Stomach cover
  d('Antacid', 'Pan 40', 'Pantoprazole 40 mg', 'tablet', '40 mg', '1 tab', '1-0-0', '5 days', 'Empty stomach'),
  d('Antacid', 'Pantocid 40', 'Pantoprazole 40 mg', 'tablet', '40 mg', '1 tab', '1-0-0', '5 days', 'Empty stomach'),
  d('Antacid', 'Pan-D', 'Pantoprazole 40 mg + Domperidone 30 mg SR', 'capsule', '40/30 mg', '1 cap', '1-0-0', '5 days', 'Empty stomach'),
  d('Antacid', 'Omez 20', 'Omeprazole 20 mg', 'capsule', '20 mg', '1 cap', '1-0-0', '5 days', 'Empty stomach'),
  // Mouth: rinses, gels, paints
  d('Mouth care', 'Hexidine mouthwash', 'Chlorhexidine gluconate 0.2%', 'mouthwash', '0.2%', '10 ml', '1-0-1', '7 days', 'Rinse & spit', [], 'Do not eat or drink for 30 minutes after'),
  d('Mouth care', 'Betadine gargle', 'Povidone iodine 2%', 'mouthwash', '2%', '10 ml in water', '1-1-1', '5 days', 'Rinse & spit', ['iodine']),
  d('Mouth care', 'Hexigel', 'Chlorhexidine gluconate 1%', 'gel', '1%', 'Apply', '1-0-1', '7 days', 'Apply locally'),
  d('Mouth care', 'Mucopain gel', 'Benzocaine 20%', 'gel', '20%', 'Apply', 'SOS', '5 days', 'Apply locally'),
  d('Mouth care', 'Zytee RB gel', 'Choline salicylate + Benzalkonium chloride', 'gel', '', 'Apply', '1-1-1', '5 days', 'Apply locally', ['aspirin']),
  d('Mouth care', 'Kenacort 0.1% oral paste', 'Triamcinolone acetonide 0.1%', 'ointment', '0.1%', 'Apply', '1-1-1', '5 days', 'Apply locally', [], 'Dab on the ulcer, do not rub'),
  d('Mouth care', 'Candid mouth paint', 'Clotrimazole 1%', 'drops', '1%', 'Apply', '1-1-1-1', '7 days', 'Apply locally'),
  d('Mouth care', 'Senquel-F toothpaste', 'Potassium nitrate 5% + Sodium monofluorophosphate', 'other', '', 'Brush', '1-0-1', '30 days', 'Apply locally', [], 'For sensitivity'),
  // Others
  d('Other', 'Pause 500', 'Tranexamic acid 500 mg', 'tablet', '500 mg', '1 tab', '1-1-1', '3 days', 'After food', [], 'For bleeding after extraction'),
  d('Other', 'Becosules', 'Vitamin B complex + Vitamin C', 'capsule', '', '1 cap', '1-0-0', '15 days'),
  d('Other', 'Limcee 500', 'Vitamin C 500 mg', 'tablet', '500 mg', '1 tab', '1-0-0', '15 days', 'Chew'),
  d('Other', 'Wysolone 10', 'Prednisolone 10 mg', 'tablet', '10 mg', '1 tab', '1-0-0', '3 days', 'After food', ['diabetes', 'peptic ulcer']),
  d('Other', 'Dexona 0.5', 'Dexamethasone 0.5 mg', 'tablet', '0.5 mg', '1 tab', '1-0-1', '3 days', 'After food', ['diabetes']),
  d('Other', 'Avil 25', 'Pheniramine maleate 25 mg', 'tablet', '25 mg', '1 tab', '0-0-1', '3 days', 'After food', [], 'May cause drowsiness'),
  d('Other', 'Cetzine 10', 'Cetirizine 10 mg', 'tablet', '10 mg', '1 tab', '0-0-1', '3 days'),
  d('Other', 'Forcan 150', 'Fluconazole 150 mg', 'tablet', '150 mg', '1 tab', '1-0-0', '1 day'),
  d('Other', 'Acivir 400', 'Acyclovir 400 mg', 'tablet', '400 mg', '1 tab', '1-1-1-1-1', '5 days'),
]

export const DRUG = Object.fromEntries(INDIAN_DRUGS.map((x) => [x.name, x])) as Record<string, Drug>

/** RxItem for a drug, matched to the clinic's own medicine master when it has the same brand. */
export function drugToItem(x: Drug, master: Medicine[] = []): RxItem {
  const m = master.find((mm) => mm.name.trim().toLowerCase() === x.name.toLowerCase())
  return { medicine_id: m?.id, name: x.name, composition: x.generic, dose: m?.default_dose ?? x.default_dose, frequency: m?.default_frequency ?? x.default_frequency,
    duration: m?.default_duration ?? x.default_duration, timing: x.timing, instructions: m?.instructions ?? x.instructions }
}

/* Built-in Rx templates per procedure. A clinic can save its own (rx_templates) from the prescription form. */
export interface BuiltInRx { key: string; name: string; diagnosis: string; drugs: string[]; advice: string; follow_up_days?: number }
export const RX_TEMPLATES: BuiltInRx[] = [
  { key: 'post_rct', name: 'Post-RCT', diagnosis: 'Irreversible pulpitis', drugs: ['Augmentin 625 Duo', 'Zerodol-P', 'Pan 40'], follow_up_days: 7,
    advice: 'Do not chew hard food on the treated side until the crown is placed. Mild pain for 2-3 days is normal. Come back if swelling increases.' },
  { key: 'post_extraction', name: 'Post-extraction', diagnosis: 'Extraction done', drugs: ['Augmentin 625 Duo', 'Metrogyl 400', 'Ketorol DT', 'Pan 40'], follow_up_days: 7,
    advice: 'Bite on the gauze for 45 minutes. No spitting, rinsing, straws or smoking for 24 hours. Cold food only today; ice pack on the cheek for the first day. Warm salt-water rinses from tomorrow.' },
  { key: 'post_implant', name: 'Post-implant', diagnosis: 'Implant placed', drugs: ['Augmentin 625 Duo', 'Metrogyl 400', 'Zerodol-SP', 'Pan 40', 'Hexidine mouthwash'], follow_up_days: 7,
    advice: 'Ice pack for the first day. Soft, cool food for 3 days. Do not chew on the implant side. Chlorhexidine rinse from tomorrow. No smoking.' },
  { key: 'post_scaling', name: 'After scaling', diagnosis: 'Chronic gingivitis', drugs: ['Hexidine mouthwash', 'Senquel-F toothpaste'],
    advice: 'Some sensitivity for a few days is normal. Brush twice a day with a soft brush and floss once a day.' },
  { key: 'abscess', name: 'Dental abscess', diagnosis: 'Periapical abscess', drugs: ['Augmentin 625 Duo', 'Metrogyl 400', 'Zerodol-P', 'Pan 40'], follow_up_days: 3,
    advice: 'Warm salt-water rinses. Come back at once if swelling spreads to the eye or neck, or you have fever or trouble swallowing.' },
  { key: 'ulcer', name: 'Mouth ulcer', diagnosis: 'Aphthous ulcer', drugs: ['Kenacort 0.1% oral paste', 'Becosules', 'Zytee RB gel'],
    advice: 'Avoid spicy and very hot food. If the ulcer does not heal in 2 weeks, come back for a check.' },
]
