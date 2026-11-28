/**
 * Deterministic checks of reported vital signs against widely used general ranges
 * (ADA glucose targets, ACC/AHA blood pressure categories, common SpO2 / fever / pulse limits).
 * These are not diagnoses: messages say the person's doctor may set different targets.
 */
import type { SafetyFlag, SeverityT } from "@/lib/agent/schemas";
import { formatReading, type ParsedReading } from "@/lib/memory/readings";

type Msg = { en: string; hi: string };

function flag(ruleId: string, severity: SeverityT, lang: string, msg: Msg): SafetyFlag {
  return { ruleId, severity, message: lang === "hi" ? msg.hi : msg.en };
}

const URGENT: Msg = {
  en: "If there is chest pain, breathlessness, confusion, fainting or weakness on one side, get emergency help now.",
  hi: "अगर सीने में दर्द, साँस फूलना, भ्रम, बेहोशी या शरीर के एक तरफ़ कमज़ोरी हो, तो तुरंत इमरजेंसी मदद लें।",
};

export function evaluateReading(r: ParsedReading, lang: string, hasDiabetes: boolean): SafetyFlag[] {
  const v = r.value;
  const what = formatReading(r, lang);
  switch (r.kind) {
    case "BLOOD_SUGAR": {
      if (v < 54) {
        return [flag("vitals-sugar-very-low", "ASK_DOCTOR", lang, {
          en: `${what} is very low. This can be dangerous. Give something sugary right away if they can swallow, and call the doctor or emergency help.`,
          hi: `${what} बहुत कम है। यह ख़तरनाक हो सकता है। अगर निगल सकें तो तुरंत कुछ मीठा दें, और डॉक्टर या इमरजेंसी मदद को बुलाएँ।`,
        })];
      }
      if (v < 70) {
        return [flag("vitals-sugar-low", "ASK_DOCTOR", lang, {
          en: `${what} is low. Watch for shaking, sweating or confusion, have something sugary, recheck in 15 minutes, and tell the doctor.`,
          hi: `${what} कम है। काँपना, पसीना या भ्रम देखें, कुछ मीठा लें, 15 मिनट बाद फिर जाँचें और डॉक्टर को बताएँ।`,
        })];
      }
      const high = r.context === "FASTING" ? 130 : 180;
      if (v > 400) {
        return [flag("vitals-sugar-very-high", "ASK_DOCTOR", lang, {
          en: `${what} is very high. Contact the doctor today, or get urgent care if they are drowsy, vomiting or very thirsty.`,
          hi: `${what} बहुत ज़्यादा है। आज ही डॉक्टर से संपर्क करें; अगर सुस्ती, उल्टी या बहुत प्यास हो तो तुरंत अस्पताल जाएँ।`,
        })];
      }
      if (v > 250) {
        return [flag("vitals-sugar-high", "ASK_DOCTOR", lang, {
          en: `${what} is high. Please let the doctor know.`,
          hi: `${what} ज़्यादा है। कृपया डॉक्टर को बताएँ।`,
        })];
      }
      if (v > high) {
        return [flag("vitals-sugar-above-target", "WARN", lang, {
          en: `${what} is above the usual target (${r.context === "FASTING" ? "80–130 fasting" : "under 180 after meals"}). Their doctor may set a different target.`,
          hi: `${what} सामान्य लक्ष्य (${r.context === "FASTING" ? "खाली पेट 80–130" : "खाने के बाद 180 से कम"}) से ऊपर है। डॉक्टर अलग लक्ष्य दे सकते हैं।`,
        })];
      }
      return hasDiabetes
        ? [flag("vitals-sugar-ok", "INFO", lang, { en: `${what} is within the usual target range.`, hi: `${what} सामान्य लक्ष्य के अंदर है।` })]
        : [];
    }
    case "BLOOD_PRESSURE": {
      // Only the top number known: judge on systolic alone (the diastolic checks are skipped).
      const dia = r.value2;
      if (v >= 180 || (dia !== null && dia >= 120)) {
        return [flag("vitals-bp-crisis", "ASK_DOCTOR", lang, {
          en: `${what} is very high. Rest 5 minutes and measure again; if it stays this high, contact the doctor now. ${URGENT.en}`,
          hi: `${what} बहुत ज़्यादा है। 5 मिनट आराम करके फिर नापें; अगर इतना ही रहे तो अभी डॉक्टर से संपर्क करें। ${URGENT.hi}`,
        })];
      }
      if (v >= 140 || (dia !== null && dia >= 90)) {
        return [flag("vitals-bp-high", "WARN", lang, {
          en: `${what} is high (140/90 or more). Keep a record and share it with the doctor.`,
          hi: `${what} ज़्यादा है (140/90 या उससे ऊपर)। रिकॉर्ड रखें और डॉक्टर को दिखाएँ।`,
        })];
      }
      if (v < 90 || (dia !== null && dia < 60)) {
        return [flag("vitals-bp-low", "WARN", lang, {
          en: `${what} is low. Sit or lie down if dizzy, drink water, and tell the doctor if it keeps happening.`,
          hi: `${what} कम है। चक्कर आए तो बैठ या लेट जाएँ, पानी पिएँ, और बार-बार हो तो डॉक्टर को बताएँ।`,
        })];
      }
      return [];
    }
    case "SPO2":
      if (v < 88) {
        return [flag("vitals-spo2-very-low", "ASK_DOCTOR", lang, {
          en: `${what} is very low. Get medical help now.`,
          hi: `${what} बहुत कम है। तुरंत डॉक्टरी मदद लें।`,
        })];
      }
      if (v < 92) {
        return [flag("vitals-spo2-low", "ASK_DOCTOR", lang, {
          en: `${what} is lower than normal. Recheck with warm hands at rest, and contact the doctor if it stays low.`,
          hi: `${what} सामान्य से कम है। गर्म हाथों से आराम में फिर जाँचें, और कम रहे तो डॉक्टर से संपर्क करें।`,
        })];
      }
      return [];
    case "PULSE":
      if (v < 50 || v > 120) {
        return [flag("vitals-pulse", "WARN", lang, {
          en: `${what} is outside the usual 60–100 range. Recheck at rest and tell the doctor, sooner if there is dizziness or chest discomfort.`,
          hi: `${what} सामान्य 60–100 से बाहर है। आराम में फिर जाँचें और डॉक्टर को बताएँ; चक्कर या सीने में तकलीफ़ हो तो जल्दी।`,
        })];
      }
      return [];
    case "TEMPERATURE":
      if (v >= 103) {
        return [flag("vitals-fever-high", "ASK_DOCTOR", lang, {
          en: `${what} is a high fever. Contact the doctor today.`,
          hi: `${what} तेज़ बुखार है। आज ही डॉक्टर से संपर्क करें।`,
        })];
      }
      if (v >= 100.4) {
        return [flag("vitals-fever", "WARN", lang, {
          en: `${what} is a fever. Older adults should tell their doctor about any fever.`,
          hi: `${what} बुखार है। बुज़ुर्गों को किसी भी बुखार के बारे में डॉक्टर को बताना चाहिए।`,
        })];
      }
      return [];
    case "WEIGHT":
      return [];
  }
}

export function evaluateReadings(readings: ParsedReading[], lang: string, hasDiabetes: boolean): SafetyFlag[] {
  return readings.flatMap((r) => evaluateReading(r, lang, hasDiabetes));
}
