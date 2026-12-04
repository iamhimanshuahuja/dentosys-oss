/* Default self-declaration (medical questions + consent), bilingual English / Hindi.
   Mirrors app.default_declaration() in migration 0011: every clinic gets it and must keep one active. */
import type { DeclarationQuestion } from '@/data/types'

export const DEFAULT_DECLARATION: { name: string; body: string; questions: DeclarationQuestion[] } = {
  name: 'Self declaration / स्व-घोषणा',
  body: 'I, the undersigned, hereby give consent to undergo any type of operation, procedure, treatment or investigation, under any kind of anaesthesia or medication, for myself / my ward at my own risk and responsibility. The prognosis, risks involved and possible complications have been explained to me in my mother tongue and I have understood everything completely.\n\n'
    + 'मैं, अधोहस्ताक्षरी, अपने / अपने आश्रित के लिए किसी भी प्रकार के ऑपरेशन, प्रक्रिया, उपचार या जाँच, किसी भी प्रकार के एनेस्थीसिया या दवा के साथ, अपने जोखिम और ज़िम्मेदारी पर करवाने की सहमति देता / देती हूँ। उपचार के परिणाम, जोखिम और संभावित जटिलताएँ मुझे मेरी मातृभाषा में समझा दी गई हैं और मैंने सब कुछ पूरी तरह समझ लिया है।',
  questions: [
    { id: 'medication', en: 'Are you taking any medication?', hi: 'क्या आपकी कोई दवा चल रही है?', type: 'yesno_detail' },
    { id: 'long_illness', en: 'Have you had any long-term illness?', hi: 'क्या आपको लम्बे समय तक कोई बीमारी रही है?', type: 'yesno_detail' },
    { id: 'allergy', en: 'Are you allergic to any medicine?', hi: 'क्या आपको किसी दवा से एलर्जी है?', type: 'yesno_detail' },
    { id: 'dental_problem', en: 'Have you ever had any problems with dental treatment in the past?', hi: 'पहले कभी दाँत का इलाज करवाते समय कोई परेशानी हुई?', type: 'yesno_detail' },
    { id: 'bp_heart', en: 'Have you ever had high blood pressure or any heart problem?', hi: 'कभी हाई ब्लड प्रेशर या कोई दिल की परेशानी हुई?', type: 'yesno_detail' },
    { id: 'diabetes', en: 'Have you ever had any sugar / diabetes issues?', hi: 'कभी शुगर / डायबिटीज़ की कोई समस्या रही है?', type: 'yesno_detail' },
    { id: 'last_check', en: 'How long ago did you get your blood pressure and sugar checked?', hi: 'कितना वक़्त पहले ख़ून, बीपी व ब्लड शुगर की जाँच करवाई है?', type: 'text' },
    { id: 'notes', en: 'Any notes to keep in mind during your treatment', hi: 'आपका इलाज करते समय कोई ध्यान रखने योग्य टिप्पणी', type: 'text' },
  ],
}

/** Answers that flag something the doctor should see (anything other than an empty / "No" answer). */
export const isFlagged = (answer?: string | null) => !!answer && !/^\s*(no|nahi|नहीं|none|nil|-)\s*$/i.test(answer)
