type Medicine = { name: string; genericName: string | null; indication: string | null; strength: string; frequency: string; timesOfDay: string[]; foodRelation: string };
type Guide = { condition: string; aliases: string[]; diet: string; source: string };
type RecordData = { name?: string; conditions: string[]; allergies: string[]; medications: Medicine[] };
export const scopePrompt = "I can read your recorded medicines, allergies and conditions, or look up saved food guidance for a condition.";
const noPrescription = "I cannot find a matching current prescription in your record. Ask your clinician which medicine is right for you.";

export function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}
function contains(text: string, term: string) {
  return !!term && (" " + normalize(text) + " ").includes(" " + normalize(term) + " ");
}
function listMedicines(rows: Medicine[]) {
  if (!rows.length) return noPrescription;
  return "Your current record lists " + rows.map(m =>
    [m.name, m.strength, m.frequency, m.timesOfDay.length ? "at " + m.timesOfDay.join(" and ") : ""].filter(Boolean).join(", ")
  ).join(". ") + ".";
}

export function answerQuestion(question: string, record: RecordData, guides: Guide[]): string {
  const q = normalize(question);
  if (/\b(code|coding|programming|python|javascript|poem|weather|recipe)\b/.test(q) || /c\+\+/i.test(question)) return scopePrompt;
  if (/\b(overdose|overdosed|can t breathe|cannot breathe|chest pain)\b/.test(q)) return "For a possible emergency, contact local emergency services now.";
  // Only reached after PIN verification, so the caller may hear their own profile name.
  if (record.name && /\b(my name|who am i|which profile|whose profile|saved (as|with|under))\b/.test(q))
    return "You are verified as the profile for " + record.name + ".";
  if (/\b(double|increase|decrease|stop|skip|missed|extra|change|safe to take|should i take more)\b/.test(q))
    return "For changes to treatment or missed doses, ask your clinician or pharmacist.";
  const named = record.medications.filter(m => [m.name, m.genericName].some(n => n && contains(q, n)));
  if (/\b(with|before|after) (food|meals?|breakfast|lunch|dinner)\b/.test(q) || /empty stomach/.test(q)) {
    if (!named.length) return "Please ask about food timing using the name of a medicine in your current record.";
    const timing: Record<string, string> = { BEFORE_FOOD: "before food", AFTER_FOOD: "after food", WITH_FOOD: "with food" };
    return named.map(m => timing[m.foodRelation] ? "Your record lists " + m.name + " " + timing[m.foodRelation] + "." :
      "Your record has no specific food timing for " + m.name + ".").join(" ");
  }
  if (/\bcan i take\b/.test(q)) return "Ask your clinician or pharmacist whether a medicine is appropriate for you.";
  const explicit = guides.filter(g => g.aliases.some(a => contains(q, a)));
  const saved = guides.filter(g => record.conditions.some(c => g.aliases.some(a => contains(c, a))));
  // A named but unknown condition must not silently fall back to a different diagnosis.
  const namesCondition = /\b(?:for|with|i have|diagnosed with)\s+(?!(?:me|my conditions?|my diet|my meals?)$)/.test(q);
  const requested = explicit.length || namesCondition ? explicit : saved;
  if (/\b(food|foods|diet|eat|eating|drink|drinks|avoid eating)\b/.test(q)) {
    // Several conditions: give the general guidance for each rather than asking the caller to choose.
    if (requested.length)
      return requested.slice(0, 3).map(g => "General food guidance for " + g.condition + ". " + g.diet).join(" ") +
        " This is general guidance, not advice about a specific dish. Ask your clinician or dietitian if unsure.";
    if (!explicit.length && !namesCondition && record.conditions.length)
      return "Your record lists " + record.conditions.join(", ") + ", but I have no saved food guidance for these. Please ask your clinician or dietitian.";
    return "I have no matching food guidance. Please name the condition in your question.";
  }
  if (/\b(allergies|allergic to)\b/.test(q))
    return record.allergies.length ? "Your recorded allergies are " + record.allergies.join(", ") + "." : "No allergies are listed in your record.";
  if (/\b(my conditions|my diagnoses|conditions do i have)\b/.test(q))
    return record.conditions.length ? "Your recorded conditions are " + record.conditions.join(", ") + "." : "No conditions are listed in your record.";
  const medicineQuery = /\b(medicines?|medications?|meds|tablets?|pills?|prescriptions?|prescribed)\b/.test(q);
  if (!explicit.length && medicineQuery) {
    const indicationMatches = record.medications.filter(m => m.indication && contains(q, m.indication));
    if (indicationMatches.length) return listMedicines(indicationMatches);
  }
  if (explicit.length > 1 && medicineQuery) return "Please ask about one condition at a time.";
  if (explicit.length && medicineQuery) {
    const matches = (named.length ? named : record.medications).filter(m =>
      m.indication && explicit.some(g => g.aliases.some(a => normalize(a) === normalize(m.indication ?? ""))));
    return listMedicines(matches);
  }
  if (named.length && /\b(when|strength|schedule|frequency|record|prescribed|what time)\b/.test(q))
    return listMedicines(named);
  if (/\b(medicine|medicines|medication|medications|tablet|tablets|pills?)\b.*\b(for|should i take|to start)\b/.test(q)) return noPrescription;
  if (/\b(my (current |active )?(medicines|medications|prescriptions|pills|medicine schedule)|what (medications|medicines) (am i on|do i take)|what am i prescribed)\b/.test(q))
    return listMedicines(record.medications);
  return scopePrompt;
}
