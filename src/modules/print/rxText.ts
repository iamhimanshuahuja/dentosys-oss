/* Prescription wording helpers: dosage pattern (1-0-1), bilingual timing / frequency / duration. */
import type { PrintSettings, RxItem } from '@/data/types'

export const TIMINGS: { en: string; hi: string }[] = [
  { en: 'After food', hi: 'खाने के बाद' },
  { en: 'Before food', hi: 'खाने से पहले' },
  { en: 'With food', hi: 'खाने के साथ' },
  { en: 'Empty stomach', hi: 'खाली पेट' },
  { en: 'After breakfast', hi: 'नाश्ते के बाद' },
  { en: 'At bedtime', hi: 'सोते समय' },
  { en: 'When needed', hi: 'जब ज़रूरत हो' },
  { en: 'Apply locally', hi: 'प्रभावित जगह पर लगाएँ' },
  { en: 'Rinse & spit', hi: 'कुल्ला करके थूकें' },
]

const ABBR: Record<string, string> = { OD: '1-0-0', BD: '1-0-1', BID: '1-0-1', TDS: '1-1-1', TID: '1-1-1', QID: '1-1-1-1', HS: '0-0-1' }

/** "BD (1-0-1)" → "1-0-1"; "TDS" → "1-1-1"; "SOS" → "SOS" */
export function dosagePattern(freq?: string) {
  if (!freq) return ''
  const m = freq.match(/\d\s*-\s*\d\s*-\s*\d(\s*-\s*\d)?/)
  if (m) return m[0].replace(/\s/g, '').split('-').join(' – ')
  const key = freq.trim().split(/[\s(]/)[0].toUpperCase()
  if (ABBR[key]) return ABBR[key].split('-').join(' – ')
  return freq
}

function frequencyWord(freq?: string, hi = false) {
  const f = (freq ?? '').toUpperCase()
  if (!f) return ''
  if (f.startsWith('SOS') || f.includes('NEEDED') || f.includes('PRN')) return hi ? 'जब ज़रूरत हो' : 'When needed'
  if (f.includes('WEEK')) return hi ? 'हफ़्ते में एक बार' : 'Once a week'
  if (f.includes('ALTERNATE')) return hi ? 'एक दिन छोड़कर' : 'Alternate days'
  return hi ? 'रोज़' : 'Daily'
}

function durationHi(d?: string) {
  if (!d) return ''
  return d.replace(/days?/i, 'दिन').replace(/weeks?/i, 'हफ़्ते').replace(/months?/i, 'महीने')
}

export function timingHi(t?: string) { return TIMINGS.find((x) => x.en.toLowerCase() === (t ?? '').toLowerCase())?.hi ?? '' }

/** The "Timing – Freq. – Duration" cell, in English and optionally Hindi. */
export function rxSchedule(it: RxItem, lang: PrintSettings['rx_language']) {
  const en = [it.timing, frequencyWord(it.frequency), it.duration].filter(Boolean).join(' – ')
  const hi = lang === 'en_hi' ? [timingHi(it.timing), frequencyWord(it.frequency, true), durationHi(it.duration)].filter(Boolean).join(' – ') : ''
  return { en, hi }
}

export const DEFAULT_PRINT: PrintSettings = {
  mode: 'full', top_mm: 45, bottom_mm: 25, tagline: '', contact_band: '', footer: '', color: '', show_signature: true, rx_language: 'en', show_medico_legal: false,
}
