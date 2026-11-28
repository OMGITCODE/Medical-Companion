import { normalize } from "@/lib/ivr/answers";

/**
 * Food-specific answers for the phone agent ("Should I eat jalebi?").
 * A food is described by nutritional traits; fixed rules per condition turn traits into a verdict.
 * An LLM may only *describe* an unknown food's traits (see classifyFoods in the route); it never decides advice.
 */
export const TRAITS = [
  "added_sugar", "sugary_drink", "deep_fried", "saturated_fat", "full_fat_dairy", "high_salt", "refined_carbs",
  "processed_meat", "whole_fruit", "high_sugar_fruit", "vegetable", "whole_grain", "legume", "nuts", "lean_protein",
  "fish", "high_potassium", "alcohol", "caffeine",
] as const;
export type Trait = (typeof TRAITS)[number];
export type Food = { name: string; traits: Trait[] };

/** Common foods (typical Indian preparation). Keys are matched as whole words in the normalized question. */
const FOODS: Record<string, Trait[]> = {
  "jalebi": ["added_sugar", "deep_fried", "refined_carbs"],
  "gulab jamun": ["added_sugar", "deep_fried", "refined_carbs"],
  "rasgulla": ["added_sugar"],
  "rasmalai": ["added_sugar", "full_fat_dairy"],
  "laddu": ["added_sugar", "saturated_fat"], "ladoo": ["added_sugar", "saturated_fat"],
  "barfi": ["added_sugar", "full_fat_dairy"], "halwa": ["added_sugar", "saturated_fat"],
  "kheer": ["added_sugar", "full_fat_dairy"], "mithai": ["added_sugar", "saturated_fat"],
  "sweets": ["added_sugar"], "sweet": ["added_sugar"], "dessert": ["added_sugar"],
  "cake": ["added_sugar", "saturated_fat", "refined_carbs"], "pastry": ["added_sugar", "saturated_fat", "refined_carbs"],
  "ice cream": ["added_sugar", "full_fat_dairy"], "chocolate": ["added_sugar", "saturated_fat"],
  "biscuit": ["added_sugar", "refined_carbs", "saturated_fat"], "cookies": ["added_sugar", "refined_carbs", "saturated_fat"],
  "sugar": ["added_sugar"], "honey": ["added_sugar"], "jaggery": ["added_sugar"], "gur": ["added_sugar"],
  "cola": ["sugary_drink", "caffeine"], "coke": ["sugary_drink", "caffeine"], "pepsi": ["sugary_drink", "caffeine"],
  "soft drink": ["sugary_drink"], "soda": ["sugary_drink"], "cold drink": ["sugary_drink"],
  "fruit juice": ["sugary_drink"], "juice": ["sugary_drink"], "energy drink": ["sugary_drink", "caffeine"],
  "samosa": ["deep_fried", "refined_carbs", "high_salt"], "kachori": ["deep_fried", "refined_carbs", "high_salt"],
  "pakora": ["deep_fried", "high_salt"], "pakoda": ["deep_fried", "high_salt"], "bhajji": ["deep_fried", "high_salt"],
  "bhaji": ["deep_fried", "high_salt"], "vada": ["deep_fried", "high_salt"], "puri": ["deep_fried", "refined_carbs"],
  "poori": ["deep_fried", "refined_carbs"], "bhatura": ["deep_fried", "refined_carbs"], "chole bhature": ["deep_fried", "refined_carbs", "high_salt"],
  "french fries": ["deep_fried", "high_salt"], "fries": ["deep_fried", "high_salt"], "chips": ["deep_fried", "high_salt"],
  "namkeen": ["deep_fried", "high_salt"], "bhujia": ["deep_fried", "high_salt"], "mathri": ["deep_fried", "refined_carbs", "high_salt"],
  "pizza": ["saturated_fat", "high_salt", "refined_carbs", "full_fat_dairy"], "burger": ["saturated_fat", "high_salt", "refined_carbs"],
  "noodles": ["refined_carbs", "high_salt"], "maggi": ["refined_carbs", "high_salt"], "pav bhaji": ["saturated_fat", "high_salt", "refined_carbs"],
  "vada pav": ["deep_fried", "high_salt", "refined_carbs"], "pani puri": ["deep_fried", "high_salt"], "golgappa": ["deep_fried", "high_salt"],
  "biryani": ["refined_carbs", "saturated_fat", "high_salt"], "naan": ["refined_carbs"], "white bread": ["refined_carbs"],
  "white rice": ["refined_carbs"], "rice": ["refined_carbs"], "maida": ["refined_carbs"],
  "pickle": ["high_salt"], "achar": ["high_salt"], "papad": ["high_salt"], "salt": ["high_salt"],
  "sausage": ["processed_meat", "high_salt", "saturated_fat"], "bacon": ["processed_meat", "high_salt", "saturated_fat"],
  "salami": ["processed_meat", "high_salt", "saturated_fat"], "red meat": ["saturated_fat"], "mutton": ["saturated_fat"],
  "ghee": ["saturated_fat"], "butter": ["saturated_fat"], "cream": ["full_fat_dairy", "saturated_fat"],
  "paneer": ["full_fat_dairy"], "cheese": ["full_fat_dairy", "high_salt"], "full fat milk": ["full_fat_dairy"],
  "apple": ["whole_fruit"], "orange": ["whole_fruit", "high_potassium"], "banana": ["whole_fruit", "high_sugar_fruit", "high_potassium"],
  "mango": ["whole_fruit", "high_sugar_fruit"], "grapes": ["whole_fruit", "high_sugar_fruit"], "chikoo": ["whole_fruit", "high_sugar_fruit"],
  "papaya": ["whole_fruit"], "guava": ["whole_fruit"], "pear": ["whole_fruit"], "watermelon": ["whole_fruit"],
  "pomegranate": ["whole_fruit"], "berries": ["whole_fruit"], "fruit": ["whole_fruit"], "fruits": ["whole_fruit"],
  "dates": ["whole_fruit", "high_sugar_fruit", "high_potassium"], "coconut water": ["high_potassium"],
  "salad": ["vegetable"], "vegetables": ["vegetable"], "spinach": ["vegetable", "high_potassium"], "palak": ["vegetable", "high_potassium"],
  "cucumber": ["vegetable"], "carrot": ["vegetable"], "tomato": ["vegetable", "high_potassium"], "potato": ["refined_carbs", "high_potassium"],
  "sabzi": ["vegetable"], "roti": ["whole_grain"], "chapati": ["whole_grain"], "phulka": ["whole_grain"],
  "oats": ["whole_grain"], "brown rice": ["whole_grain"], "millet": ["whole_grain"], "ragi": ["whole_grain"], "daliya": ["whole_grain"],
  "poha": ["refined_carbs"], "upma": ["refined_carbs"], "idli": ["refined_carbs"], "dosa": ["refined_carbs"],
  "dal": ["legume"], "lentils": ["legume"], "chana": ["legume"], "rajma": ["legume", "high_potassium"], "sprouts": ["legume"],
  "almonds": ["nuts"], "walnuts": ["nuts"], "nuts": ["nuts"], "peanuts": ["nuts"],
  "egg": ["lean_protein"], "eggs": ["lean_protein"], "chicken": ["lean_protein"], "fish": ["fish", "lean_protein"],
  "curd": ["lean_protein"], "dahi": ["lean_protein"], "yogurt": ["lean_protein"], "buttermilk": ["lean_protein"], "chaas": ["lean_protein"],
  "milk": ["lean_protein"], "tea": ["caffeine"], "chai": ["caffeine", "added_sugar"], "coffee": ["caffeine"],
  "alcohol": ["alcohol"], "beer": ["alcohol"], "wine": ["alcohol"], "whisky": ["alcohol"],
};

type Level = "avoid" | "limit" | "ask" | "ok" | "good";
type Rule = [Level, string];
const SEVERITY: Record<Level, number> = { avoid: 4, ask: 3, limit: 2, ok: 1, good: 0 };
const PHRASE: Record<Level, string> = {
  avoid: "best avoided", limit: "only for a small portion, occasionally", ask: "something to check with your clinician first",
  ok: "fine in moderation", good: "a good choice",
};

/** Keys are lower-case DiseaseGuide conditions. Traits without a rule count as neutral. */
const RULES: Record<string, Partial<Record<Trait, Rule>>> = {
  "diabetes": {
    added_sugar: ["avoid", "it is high in added sugar, which raises blood sugar quickly"],
    sugary_drink: ["avoid", "sugary drinks raise blood sugar very quickly"],
    refined_carbs: ["limit", "refined flour and white rice raise blood sugar faster than whole grains"],
    deep_fried: ["limit", "fried food adds a lot of fat and calories"],
    high_sugar_fruit: ["limit", "it is a sweeter fruit, so keep the portion small"],
    whole_fruit: ["ok", "whole fruit has fibre; have one portion at a time, not as juice"],
    alcohol: ["ask", "alcohol can cause low blood sugar with some diabetes medicines"],
    vegetable: ["good", "vegetables have fibre and little sugar"], whole_grain: ["good", "whole grains raise blood sugar more slowly"],
    legume: ["good", "pulses have fibre and protein"], nuts: ["good", "a small handful of nuts is a healthy snack"],
    lean_protein: ["good", "it has protein and little sugar"], fish: ["good", "fish is a healthy protein"],
  },
  "high cholesterol": {
    deep_fried: ["avoid", "deep-fried food is high in fat that raises cholesterol"],
    processed_meat: ["avoid", "processed meat is high in saturated fat and salt"],
    saturated_fat: ["limit", "it is high in saturated fat, which raises cholesterol"],
    full_fat_dairy: ["limit", "full-fat dairy is high in saturated fat"],
    added_sugar: ["limit", "added sugar can raise blood fats"], sugary_drink: ["limit", "sugary drinks can raise blood fats"],
    whole_fruit: ["good", "fruit has fibre that helps lower cholesterol"], vegetable: ["good", "vegetables have fibre and no cholesterol"],
    whole_grain: ["good", "whole grains like oats help lower cholesterol"], legume: ["good", "pulses have fibre that helps lower cholesterol"],
    nuts: ["good", "a small handful of nuts has healthy fats"], fish: ["good", "fish has healthy fats"],
  },
  "hypertension": {
    high_salt: ["avoid", "it is high in salt, which raises blood pressure"],
    processed_meat: ["avoid", "processed meat is very salty"],
    deep_fried: ["limit", "fried snacks are usually salty and fatty"], alcohol: ["limit", "alcohol raises blood pressure"],
    sugary_drink: ["limit", "sugary drinks add empty calories"],
    whole_fruit: ["good", "fruit has potassium and fibre that help blood pressure"], vegetable: ["good", "vegetables help lower blood pressure"],
    whole_grain: ["good", "whole grains are part of a blood-pressure friendly diet"], legume: ["good", "pulses are low in salt and high in fibre"],
  },
  "heart disease": {
    deep_fried: ["avoid", "deep-fried food is bad for the heart"], processed_meat: ["avoid", "processed meat is high in salt and saturated fat"],
    high_salt: ["limit", "salt raises blood pressure and strains the heart"], saturated_fat: ["limit", "saturated fat raises cholesterol"],
    full_fat_dairy: ["limit", "full-fat dairy is high in saturated fat"], added_sugar: ["limit", "added sugar is not heart friendly"],
    sugary_drink: ["limit", "sugary drinks are not heart friendly"], alcohol: ["ask", "alcohol can affect the heart and heart medicines"],
    whole_fruit: ["good", "fruit is heart friendly"], vegetable: ["good", "vegetables are heart friendly"],
    whole_grain: ["good", "whole grains are heart friendly"], legume: ["good", "pulses are heart friendly"], fish: ["good", "fish has healthy fats"],
  },
  "typhoid": {
    deep_fried: ["avoid", "fried food is hard to digest during typhoid"],
    processed_meat: ["avoid", "it is heavy and a common source of infection"],
    saturated_fat: ["limit", "rich, fatty food is hard to digest while recovering"],
    vegetable: ["ok", "eat vegetables well cooked; avoid raw salads from outside"],
    whole_fruit: ["ok", "washed, peeled fruit is fine"],
    lean_protein: ["good", "soft protein like eggs, curd or dal helps recovery"], legume: ["good", "well-cooked dal is easy to digest"],
    refined_carbs: ["ok", "soft rice, khichdi or idli are easy to digest"],
    alcohol: ["avoid", "alcohol slows recovery"],
  },
  "jaundice": {
    deep_fried: ["avoid", "fried, oily food strains the liver"], alcohol: ["avoid", "alcohol harms the liver"],
    processed_meat: ["avoid", "processed meat is fatty and salty"], saturated_fat: ["limit", "rich, fatty food strains the liver"],
    full_fat_dairy: ["limit", "full-fat dairy is heavy on the liver"], added_sugar: ["limit", "keep sweets small"],
    whole_fruit: ["good", "fruit is light and easy to digest"], vegetable: ["good", "cooked vegetables are easy on the liver"],
    whole_grain: ["good", "whole grains are a light, healthy choice"], legume: ["good", "dal is a light source of protein"],
  },
  "kidney disease": {
    high_salt: ["avoid", "salt is hard on the kidneys and raises blood pressure"], processed_meat: ["avoid", "processed meat is very salty"],
    high_potassium: ["ask", "it is high in potassium, which some kidney patients must limit"],
    legume: ["ask", "the right amount of protein and potassium depends on your kidney function"],
    lean_protein: ["ask", "the right amount of protein depends on your kidney function"],
    sugary_drink: ["limit", "sugary drinks add empty calories"], deep_fried: ["limit", "fried snacks are usually salty"],
  },
};

const NO_RULE: Record<string, string> = {
  "asthma": "there is no specific food rule; avoid it only if it triggers your symptoms",
  "thyroid": "there is no specific food rule; take thyroid medicine apart from food if your clinician advised it",
};

/** Foods from the built-in list mentioned in the question (longest names first, no overlaps). */
export function findKnownFoods(question: string): Food[] {
  let q = " " + normalize(question) + " ";
  const found: Food[] = [];
  for (const key of Object.keys(FOODS).sort((a, b) => b.length - a.length)) {
    const k = " " + key + " ";
    if (q.includes(k)) {
      found.push({ name: key, traits: FOODS[key] });
      q = q.replace(k, " ");
    }
  }
  return found;
}

/**
 * Verdict for each food against each condition. `conditions` are lower-case DiseaseGuide names.
 * Returns null when there is no food to judge.
 */
export function judgeFoods(foods: Food[], conditions: string[], allergies: string[]): string | null {
  if (!foods.length) return null;
  const realAllergies = allergies.map(a => normalize(a)).filter(a => a && !/^(none|no|nil|na|n a|nothing)$/.test(a));
  const parts: string[] = [];
  for (const food of foods.slice(0, 2)) {
    const allergy = realAllergies.find(a => normalize(food.name).includes(a) || a.includes(normalize(food.name)) ||
      (a.includes("nut") && food.traits.includes("nuts")) || (/(milk|dairy|lactose)/.test(a) && food.traits.includes("full_fat_dairy")));
    if (allergy) {
      parts.push(`Your record lists an allergy to ${allergy}, so avoid ${food.name}.`);
      continue;
    }
    if (!conditions.length) {
      parts.push(`Your record has no conditions listed, so I have no condition-specific advice about ${food.name}.`);
      continue;
    }
    const lines: string[] = [];
    let worst: Level = "good";
    for (const c of conditions) {
      const rules = RULES[c];
      if (!rules) {
        lines.push(`For ${c}, ${NO_RULE[c] ?? "I have no specific food rule"}.`);
        continue;
      }
      const hits = food.traits.map(t => rules[t]).filter((r): r is Rule => !!r)
        .sort((a, b) => SEVERITY[b[0]] - SEVERITY[a[0]]);
      const [level, reason] = hits[0] ?? ["ok", "it is not a problem food for this condition in normal amounts"];
      if (SEVERITY[level] > SEVERITY[worst]) worst = level;
      lines.push(`For ${c}, ${food.name} is ${PHRASE[level]}: ${reason}.`);
    }
    const ruled = conditions.some(c => RULES[c]);
    parts.push((ruled ? `Overall, ${food.name} is ${PHRASE[worst]} for you. ` : "") + lines.join(" "));
  }
  return parts.join(" ") + " This is general guidance, not a medical instruction.";
}

/** Built-in names for the conditions above (same as the DiseaseGuide rows), for callers without a DB lookup. */
const CONDITIONS = [
  { condition: "Diabetes", aliases: ["diabetes", "diabetic", "diabities", "type 1 diabetes", "type 2 diabetes", "blood sugar"] },
  { condition: "High Cholesterol", aliases: ["high cholesterol", "cholesterol", "hypercholesterolemia", "high ldl"] },
  { condition: "Hypertension", aliases: ["hypertension", "high blood pressure", "high bp", "bp"] },
  { condition: "Heart Disease", aliases: ["heart disease", "heart problem", "heart condition", "coronary artery disease", "cardiac"] },
  { condition: "Kidney Disease", aliases: ["kidney disease", "chronic kidney disease", "ckd", "kidney problem"] },
  { condition: "Asthma", aliases: ["asthma", "asthmatic"] },
  { condition: "Thyroid", aliases: ["thyroid", "hypothyroidism", "hyperthyroidism", "thyroid problem"] },
  { condition: "Typhoid", aliases: ["typhoid", "typhoid fever", "enteric fever"] },
  { condition: "Jaundice", aliases: ["jaundice", "hepatitis", "liver problem"] },
];

/** Lower-case condition names for the question: the ones the caller names, else the ones in their record. */
export function conditionsFor(
  question: string,
  recordConditions: string[],
  guides: { condition: string; aliases: string[] }[] = CONDITIONS,
) {
  const has = (text: string, a: string) => (" " + normalize(text) + " ").includes(" " + normalize(a) + " ");
  // Rules exist for these names; the database guides may not cover every condition, so add the built-in list.
  const all = [...guides, ...CONDITIONS.filter(c => !guides.some(g => g.condition.toLowerCase() === c.condition.toLowerCase()))];
  const named = all.filter(g => g.aliases.some(a => has(question, a)));
  if (named.length) return named.map(g => g.condition.toLowerCase());
  const known = all.filter(g => recordConditions.some(c => g.aliases.some(a => has(c, a)))).map(g => g.condition.toLowerCase());
  // Recorded conditions with no rules are still listed, so the answer never says "no conditions".
  const other = recordConditions.map(c => normalize(c)).filter(c => c && !all.some(g => g.aliases.some(a => has(c, a))));
  return [...known, ...other];
}

/** Matches "can I eat / should I have / is X ok" style questions. ("take" is left to medicine questions.) */
export function isFoodQuestion(question: string) {
  return /\b(eat|eating|drink|drinking|have|having|food|foods|snack|okay|ok|good for|bad for|allowed)\b/.test(normalize(question));
}
