/* Procedure note templates. A template is a short form; its answers are saved in clinical_notes.fields
   and also written out as the note body (for print, search and the AI brief). Migration 0029. */

export type ProcFieldType = 'text' | 'number' | 'select' | 'chips' | 'per' | 'textarea' | 'toggle'
export interface ProcField {
  key: string
  label: string
  type: ProcFieldType
  options?: string[]
  placeholder?: string
  /** 'per': one small input for each chip chosen in this chips field (e.g. working length per canal) */
  of?: string
  unit?: string
  default?: string
  /** half width on desktop */
  half?: boolean
}
export interface ProcTemplate { key: string; name: string; short: string; rx?: string; fields: ProcField[] }

const LA = ['2% lignocaine with adrenaline 1:80,000', '2% lignocaine plain', '4% articaine with adrenaline 1:100,000', '3% mepivacaine plain']
const BLOCK = ['Infiltration', 'IANB', 'PSA', 'Palatal', 'Intraligamentary', 'None']

export const PROCEDURE_TEMPLATES: ProcTemplate[] = [
  {
    key: 'rct', name: 'Root canal treatment', short: 'RCT', rx: 'post_rct',
    fields: [
      { key: 'visit', label: 'Visit', type: 'select', options: ['Single visit RCT', 'Access + BMP', 'Cleaning & shaping', 'Obturation', 'Re-RCT'], half: true },
      { key: 'la', label: 'Anaesthesia', type: 'select', options: [...LA, 'Not needed'], half: true },
      { key: 'canals', label: 'Canals found', type: 'chips', options: ['MB', 'MB2', 'DB', 'P', 'M', 'D', 'ML', 'DL', 'B', 'L', 'Single'] },
      { key: 'wl', label: 'Working length', type: 'per', of: 'canals', unit: 'mm' },
      { key: 'wl_method', label: 'Length by', type: 'select', options: ['Apex locator + IOPA', 'Apex locator', 'IOPA'], half: true },
      { key: 'reference', label: 'Reference point', type: 'text', placeholder: 'e.g. MB cusp tip', half: true },
      { key: 'maf', label: 'Master apical file', type: 'per', of: 'canals', placeholder: '25/.06' },
      { key: 'irrigation', label: 'Irrigation', type: 'text', default: '3% NaOCl, 17% EDTA, saline', half: true },
      { key: 'medicament', label: 'Intracanal medicament', type: 'select', options: ['None', 'Calcium hydroxide', 'Triple antibiotic paste', 'Formocresol'], half: true },
      { key: 'obturation', label: 'Obturation', type: 'select', options: ['Not yet', 'Lateral condensation', 'Single cone', 'Warm vertical', 'Thermoplasticised (Obtura)'], half: true },
      { key: 'sealer', label: 'Sealer', type: 'select', options: ['AH Plus', 'Bioceramic sealer', 'Zinc oxide eugenol', 'Sealapex', 'Apexit'], half: true },
      { key: 'restoration', label: 'Temporary / final restoration', type: 'select', options: ['Cavit', 'IRM', 'GIC', 'Composite', 'Post & core planned', 'Crown planned'], half: true },
      { key: 'postop_xray', label: 'Post-op IOPA taken', type: 'toggle', half: true },
      { key: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Findings, next visit…' },
    ],
  },
  {
    key: 'extraction', name: 'Extraction', short: 'Extraction', rx: 'post_extraction',
    fields: [
      { key: 'type', label: 'Type', type: 'select', options: ['Simple', 'Surgical (flap)', 'Trans-alveolar', 'Impacted third molar', 'Root stump'], half: true },
      { key: 'indication', label: 'Reason', type: 'select', options: ['Caries, non-restorable', 'Periodontal', 'Orthodontic', 'Impaction', 'Fractured', 'Retained deciduous'], half: true },
      { key: 'la', label: 'Anaesthesia', type: 'select', options: LA, half: true },
      { key: 'block', label: 'Block', type: 'chips', options: BLOCK },
      { key: 'cartridges', label: 'Cartridges used', type: 'number', placeholder: '1.5', half: true },
      { key: 'bone', label: 'Bone removal / sectioning', type: 'select', options: ['None', 'Bone guttering', 'Tooth sectioned', 'Both'], half: true },
      { key: 'socket', label: 'Socket', type: 'select', options: ['Irrigated, curetted', 'Socket preservation graft', 'PRF placed'], half: true },
      { key: 'sutures', label: 'Sutures', type: 'select', options: ['None', '3-0 silk', '3-0 vicryl', '4-0 vicryl'], half: true },
      { key: 'haemostasis', label: 'Haemostasis', type: 'select', options: ['Pressure pack', 'Gelfoam', 'Surgicel', 'Tranexamic acid pack'], half: true },
      { key: 'complications', label: 'Complications', type: 'select', options: ['None', 'Root tip left (documented)', 'Root fracture, retrieved', 'Sinus exposure', 'Excess bleeding'], half: true },
      { key: 'instructions', label: 'Post-op instructions given', type: 'toggle', default: 'yes', half: true },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ],
  },
  {
    key: 'implant', name: 'Implant placement', short: 'Implant', rx: 'post_implant',
    fields: [
      { key: 'brand', label: 'Brand / system', type: 'select', options: ['Osstem', 'Dentium', 'Nobel Biocare', 'Straumann', 'MIS', 'Adin', 'Bioline', 'Alpha-Bio', 'Megagen', 'Noris', 'Genesis', 'Other'], half: true },
      { key: 'product', label: 'Implant line', type: 'text', placeholder: 'e.g. TS III SA', half: true },
      { key: 'diameter', label: 'Diameter', type: 'number', unit: 'mm', placeholder: '4.0', half: true },
      { key: 'length', label: 'Length', type: 'number', unit: 'mm', placeholder: '10', half: true },
      { key: 'lot', label: 'Lot no.', type: 'text', placeholder: 'From the box label', half: true },
      { key: 'ref', label: 'REF / catalogue no.', type: 'text', half: true },
      { key: 'torque', label: 'Insertion torque', type: 'number', unit: 'Ncm', placeholder: '35', half: true },
      { key: 'isq', label: 'ISQ', type: 'number', half: true },
      { key: 'bone', label: 'Bone density', type: 'select', options: ['D1', 'D2', 'D3', 'D4'], half: true },
      { key: 'stage', label: 'Protocol', type: 'select', options: ['Two stage (cover screw)', 'One stage (healing abutment)', 'Immediate load'], half: true },
      { key: 'graft', label: 'Graft / membrane', type: 'text', placeholder: 'e.g. Bio-Oss 0.5 g, collagen membrane', half: true },
      { key: 'la', label: 'Anaesthesia', type: 'select', options: LA, half: true },
      { key: 'sutures', label: 'Sutures', type: 'select', options: ['None', '3-0 silk', '4-0 vicryl', '5-0 prolene'], half: true },
      { key: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Sticker placed in record, review date…' },
    ],
  },
  {
    key: 'filling', name: 'Restoration (filling)', short: 'Filling',
    fields: [
      { key: 'class', label: 'Cavity', type: 'select', options: ['Class I', 'Class II', 'Class III', 'Class IV', 'Class V', 'Core build-up'], half: true },
      { key: 'material', label: 'Material', type: 'select', options: ['Composite', 'GIC', 'RMGIC', 'Amalgam', 'Zirconomer'], half: true },
      { key: 'shade', label: 'Shade', type: 'text', placeholder: 'A2', half: true },
      { key: 'liner', label: 'Liner / base', type: 'select', options: ['None', 'Calcium hydroxide', 'GIC liner', 'MTA (indirect pulp cap)'], half: true },
      { key: 'notes', label: 'Notes', type: 'textarea' },
    ],
  },
]

export const PROC = Object.fromEntries(PROCEDURE_TEMPLATES.map((t) => [t.key, t])) as Record<string, ProcTemplate>

export const defaultFields = (t: ProcTemplate) => Object.fromEntries(t.fields.filter((f) => f.default).map((f) => [f.key, f.default!])) as Record<string, string>

/** "Canals: MB, DB, P" lines for the note body. Empty answers are skipped. */
export function procLines(t: ProcTemplate, v: Record<string, string>): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = []
  for (const f of t.fields) {
    let value = ''
    if (f.type === 'per') {
      const of = (v[f.of!] ?? '').split(',').filter(Boolean)
      value = of.map((c) => (v[`${f.key}_${c}`] ? `${c} ${v[`${f.key}_${c}`]}${f.unit ? ` ${f.unit}` : ''}` : '')).filter(Boolean).join(', ')
    } else if (f.type === 'chips') value = (v[f.key] ?? '').split(',').filter(Boolean).join(', ')
    else if (f.type === 'toggle') value = v[f.key] === 'yes' ? 'Yes' : ''
    else value = v[f.key] ? `${v[f.key]}${f.unit ? ` ${f.unit}` : ''}` : ''
    if (value) out.push({ label: f.label, value })
  }
  return out
}

export const procBody = (t: ProcTemplate, v: Record<string, string>, teeth: number[]) =>
  [`${t.name}${teeth.length ? ` · tooth ${teeth.join(', ')}` : ''}`, ...procLines(t, v).map((l) => `${l.label}: ${l.value}`)].join('\n')
