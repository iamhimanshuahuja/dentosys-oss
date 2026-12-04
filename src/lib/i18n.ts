/* App language: English or Hindi (हिन्दी), chosen per device from the profile menu.
   Covers the screens the front desk lives in: menus, Queue and Calendar. Text not in the table stays in English,
   so a missing word never breaks a screen. Prints and the health declaration have their own Hindi (see print/ and declaration/). */
import { useSyncExternalStore } from 'react'

export type Lang = 'en' | 'hi'
const KEY = 'dentosys.lang'
const listeners = new Set<() => void>()

function read(): Lang { try { return localStorage.getItem(KEY) === 'hi' ? 'hi' : 'en' } catch { return 'en' } }
let current: Lang = read()

export function setLang(l: Lang) {
  current = l
  try { localStorage.setItem(KEY, l) } catch { /* private mode: keep it for this tab only */ }
  try { document.documentElement.lang = l === 'hi' ? 'hi' : 'en' } catch { /* no DOM */ }
  listeners.forEach((f) => f())
}
export const getLang = () => current

const HI: Record<string, string> = {
  // main menu
  Overview: 'सारांश', Calendar: 'कैलेंडर', Queue: 'कतार', Patients: 'मरीज़', Billing: 'बिलिंग', Coupons: 'कूपन', Expenses: 'खर्च',
  Staff: 'स्टाफ़', 'Lab work': 'लैब का काम', Inventory: 'स्टॉक', Messages: 'संदेश', Reports: 'रिपोर्ट', Settings: 'सेटिंग्स', Help: 'मदद',
  Menu: 'मेन्यू', Branches: 'शाखाएँ', 'All branches': 'सभी शाखाएँ', More: 'और', 'Dark mode': 'डार्क मोड',
  'My profile': 'मेरी प्रोफ़ाइल', 'Change password': 'पासवर्ड बदलें', 'Public booking page': 'ऑनलाइन बुकिंग पेज', 'Sign out': 'साइन आउट',
  Language: 'भाषा', 'हिन्दी में देखें': 'हिन्दी में देखें', 'Switch to English': 'English में देखें',
  // settings menu
  'Clinic profile': 'क्लिनिक प्रोफ़ाइल', Features: 'फ़ीचर', 'Branding & theme': 'ब्रांडिंग और थीम', 'Prints & letterhead': 'प्रिंट और लेटरहेड',
  'Patient portal': 'मरीज़ पोर्टल', Team: 'टीम', 'Roles & permissions': 'रोल और अनुमतियाँ', 'Treatments & prices': 'इलाज और दाम',
  Medicines: 'दवाइयाँ', Diagnoses: 'निदान', 'Appointment types': 'अपॉइंटमेंट के प्रकार', 'Chairs & rooms': 'चेयर और कमरे',
  'Health declaration': 'स्वास्थ्य घोषणा', 'Consent forms': 'सहमति फ़ॉर्म', 'Messaging API': 'मैसेजिंग API', 'Online payments': 'ऑनलाइन भुगतान', 'WhatsApp Business': 'WhatsApp बिज़नेस',
  Automations: 'ऑटोमेशन', 'Message templates': 'संदेश टेम्पलेट', 'Plan & billing': 'प्लान और भुगतान', 'Audit log': 'ऑडिट लॉग',
  'Settings section': 'सेटिंग्स का हिस्सा', 'Choose a section…': 'हिस्सा चुनें…',
  // queue
  "Today's queue": 'आज की कतार', 'My queue': 'मेरी कतार', waiting: 'इंतज़ार में', Expected: 'आने वाले', Waiting: 'इंतज़ार में', 'In chair': 'चेयर पर', Done: 'हो गया',
  'Check in': 'चेक-इन', 'Send to chair': 'चेयर पर भेजें', Complete: 'पूरा करें', Approve: 'मंज़ूर करें', Bill: 'बिल बनाएँ', Empty: 'खाली',
  'Add walk-in': 'वॉक-इन जोड़ें', 'Self check-in QR': 'सेल्फ़ चेक-इन QR', 'Waiting-room display': 'वेटिंग रूम स्क्रीन', 'Mark no-show': 'नहीं आए', 'Booked online · needs approval': 'ऑनलाइन बुकिंग · मंज़ूरी चाहिए',
  'Waiting {n} min': '{n} मिनट से इंतज़ार', 'Sent to the billing desk': 'बिलिंग डेस्क पर भेजा', 'Create the invoice now?': 'अभी बिल बनाएँ?',
  'Starts now and gets the next token': 'अभी शुरू, अगला टोकन मिलेगा', Patient: 'मरीज़', Doctor: 'डॉक्टर', Branch: 'शाखा', 'Visit type': 'विज़िट का प्रकार', Close: 'बंद करें',
  // calendar
  Day: 'दिन', Week: 'हफ़्ता', Month: 'महीना', Requests: 'अनुरोध', Today: 'आज', Book: 'बुक करें', 'Block time': 'समय रोकें',
  'By doctor': 'डॉक्टर के हिसाब से', 'By chair': 'चेयर के हिसाब से', Confirm: 'पक्का करें', Decline: 'मना करें', Reschedule: 'समय बदलें', 'Change time': 'समय बदलें',
  'No appointments': 'कोई अपॉइंटमेंट नहीं', 'Tap + to book one.': 'बुक करने के लिए + दबाएँ।',
}

/** translate a UI string; {n}-style placeholders are filled from vars */
export function t(text: string, vars?: Record<string, string | number>): string {
  let out = current === 'hi' ? HI[text] ?? text : text
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replace(`{${k}}`, String(v))
  return out
}

/** re-render when the language changes; returns t bound to the current language */
export function useT() {
  const lang = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, () => current, () => 'en' as Lang)
  return { lang, t }
}
