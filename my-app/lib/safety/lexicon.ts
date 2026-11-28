/**
 * Small, hand-curated vocabularies for the deterministic safety rules.
 * Everything is lower-case. Hindi terms are included where they are common in speech.
 * This is a hackathon-sized list, not a drug database: unknown drugs fall through to OpenFDA.
 */

/** Brand / generic name -> active ingredients. */
export const DRUG_INGREDIENTS: Record<string, string[]> = {
  // paracetamol / acetaminophen
  paracetamol: ["paracetamol"],
  acetaminophen: ["paracetamol"],
  crocin: ["paracetamol"],
  calpol: ["paracetamol"],
  dolo: ["paracetamol"],
  tylenol: ["paracetamol"],
  panadol: ["paracetamol"],
  metacin: ["paracetamol"],
  pacimol: ["paracetamol"],
  combiflam: ["ibuprofen", "paracetamol"],
  sinarest: ["paracetamol", "phenylephrine", "chlorpheniramine"],
  // NSAIDs / aspirin
  ibuprofen: ["ibuprofen"],
  brufen: ["ibuprofen"],
  advil: ["ibuprofen"],
  diclofenac: ["diclofenac"],
  voveran: ["diclofenac"],
  naproxen: ["naproxen"],
  aceclofenac: ["aceclofenac"],
  zerodol: ["aceclofenac"],
  "mefenamic acid": ["mefenamic acid"],
  meftal: ["mefenamic acid"],
  ketorolac: ["ketorolac"],
  aspirin: ["aspirin"],
  disprin: ["aspirin"],
  ecosprin: ["aspirin"],
  // diabetes
  metformin: ["metformin"],
  glycomet: ["metformin"],
  glucophage: ["metformin"],
  obimet: ["metformin"],
  glimepiride: ["glimepiride"],
  amaryl: ["glimepiride"],
  gliclazide: ["gliclazide"],
  insulin: ["insulin"],
  // blood pressure
  amlodipine: ["amlodipine"],
  amlong: ["amlodipine"],
  stamlo: ["amlodipine"],
  norvasc: ["amlodipine"],
  felodipine: ["felodipine"],
  nifedipine: ["nifedipine"],
  telmisartan: ["telmisartan"],
  telma: ["telmisartan"],
  losartan: ["losartan"],
  losar: ["losartan"],
  "telma-am": ["telmisartan", "amlodipine"],
  // statins
  atorvastatin: ["atorvastatin"],
  atorva: ["atorvastatin"],
  lipitor: ["atorvastatin"],
  rosuvastatin: ["rosuvastatin"],
  rosuvas: ["rosuvastatin"],
  crestor: ["rosuvastatin"],
  simvastatin: ["simvastatin"],
  zocor: ["simvastatin"],
  lovastatin: ["lovastatin"],
  // blood thinners
  warfarin: ["warfarin"],
  clopidogrel: ["clopidogrel"],
  clopilet: ["clopidogrel"],
  apixaban: ["apixaban"],
  rivaroxaban: ["rivaroxaban"],
  // antibiotics
  amoxicillin: ["amoxicillin"],
  mox: ["amoxicillin"],
  augmentin: ["amoxicillin", "clavulanate"],
  ampicillin: ["ampicillin"],
  cloxacillin: ["cloxacillin"],
  azithromycin: ["azithromycin"],
  azithral: ["azithromycin"],
  ciprofloxacin: ["ciprofloxacin"],
  cotrimoxazole: ["sulfamethoxazole", "trimethoprim"],
  "co-trimoxazole": ["sulfamethoxazole", "trimethoprim"],
  septran: ["sulfamethoxazole", "trimethoprim"],
  bactrim: ["sulfamethoxazole", "trimethoprim"],
  sulfamethoxazole: ["sulfamethoxazole"],
  // stomach
  pantoprazole: ["pantoprazole"],
  pantocid: ["pantoprazole"],
  "pan-d": ["pantoprazole", "domperidone"],
  omeprazole: ["omeprazole"],
  // thyroid
  levothyroxine: ["levothyroxine"],
  thyronorm: ["levothyroxine"],
  eltroxin: ["levothyroxine"],
  // others
  cetirizine: ["cetirizine"],
  levocetirizine: ["levocetirizine"],
};

export const NSAIDS = new Set(["ibuprofen", "diclofenac", "naproxen", "aceclofenac", "mefenamic acid", "ketorolac", "aspirin"]);
export const BLOOD_THINNERS = new Set(["warfarin", "clopidogrel", "apixaban", "rivaroxaban", "aspirin"]);
/** Grapefruit raises blood levels of these (CYP3A4). */
export const GRAPEFRUIT_SENSITIVE = new Set(["amlodipine", "felodipine", "nifedipine", "simvastatin", "atorvastatin", "lovastatin"]);

/** Allergy label -> ingredients that belong to that class. */
export const ALLERGY_CLASSES: Record<string, string[]> = {
  penicillin: ["penicillin", "amoxicillin", "ampicillin", "cloxacillin"],
  sulfa: ["sulfamethoxazole", "sulfasalazine"],
  sulpha: ["sulfamethoxazole", "sulfasalazine"],
  sulfonamide: ["sulfamethoxazole", "sulfasalazine"],
  nsaid: [...NSAIDS],
  nsaids: [...NSAIDS],
  aspirin: ["aspirin"],
  ibuprofen: ["ibuprofen"],
  paracetamol: ["paracetamol"],
};

/** Condition tag synonyms -> canonical condition. */
export const CONDITION_SYNONYMS: Record<string, "diabetes" | "hypertension" | "kidney"> = {
  diabetes: "diabetes",
  diabetic: "diabetes",
  "type 2 diabetes": "diabetes",
  "type 1 diabetes": "diabetes",
  "diabetes mellitus": "diabetes",
  sugar: "diabetes", // common Indian usage: "she has sugar"
  "मधुमेह": "diabetes",
  "शुगर": "diabetes",
  hypertension: "hypertension",
  "high bp": "hypertension",
  "high blood pressure": "hypertension",
  bp: "hypertension",
  "उच्च रक्तचाप": "hypertension",
  "kidney disease": "kidney",
  "chronic kidney disease": "kidney",
  ckd: "kidney",
  "renal disease": "kidney",
  "renal failure": "kidney",
};

/** Pure sweeteners: grams eaten ≈ grams of sugar. */
export const SWEETENERS = ["sugar", "jaggery", "gur", "honey", "chini", "shakkar", "चीनी", "शक्कर", "गुड़", "शहद"];
/** Sweet foods (sugar ≈ half their weight). */
export const SWEET_FOODS = [
  "sweet", "sweets", "mithai", "dessert", "desserts", "cake", "cakes", "pastry", "pastries", "chocolate", "chocolates",
  "candy", "candies", "ice cream", "icecream", "kheer", "halwa", "rasgulla", "rasgullas", "rasagulla",
  "gulab jamun", "gulab jamuns", "laddoo", "laddoos", "ladoo", "ladoos", "laddu", "laddus", "jalebi",
  "jalebis", "barfi", "barfis", "peda", "pedas", "kaju katli", "biscuit", "biscuits", "cookie", "cookies",
  "मिठाई", "मीठा", "लड्डू", "जलेबी", "रसगुल्ला", "गुलाब जामुन", "बर्फी", "हलवा", "खीर",
];
/** Sugary drinks (~10 g sugar per 100 ml). */
export const SWEET_DRINKS = ["soda", "cola", "coke", "pepsi", "soft drink", "soft drinks", "cold drink", "cold drinks", "juice", "sharbat", "lassi", "milkshake", "शरबत", "कोल्ड ड्रिंक", "जूस"];
/** Words that cancel a sugar mention just before it ("sugar-free", "no sugar", "diet coke"). */
export const SUGAR_NEGATORS = ["sugar free", "sugar-free", "sugarfree", "no sugar", "without sugar", "diet", "zero", "unsweetened", "बिना चीनी", "शुगर फ्री"];

export const SALTY_FOODS = [
  "salt", "namak", "pickle", "pickles", "achar", "achaar", "papad", "papads", "chips", "namkeen", "bhujia",
  "instant noodles", "maggi", "soy sauce", "salted", "fries", "processed meat", "bacon", "sausage", "sausages",
  "नमक", "अचार", "पापड़", "नमकीन",
];

export const ALCOHOL_TERMS = [
  "alcohol", "alcoholic", "wine", "wines", "beer", "beers", "whisky", "whiskey", "vodka", "rum", "gin", "brandy",
  "peg", "pegs", "daru", "daaru", "liquor", "toddy", "cocktail", "cocktails", "champagne", "शराब", "दारू", "बियर",
];

export const GRAPEFRUIT_TERMS = ["grapefruit", "grapefruits", "grapefruit juice", "pomelo", "चकोतरा"];

/** Number words (en + hi) -> value. "a"/"an" count as 1 only before a unit. */
export const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, half: 0.5, quarter: 0.25, couple: 2, few: 3, several: 4, dozen: 12,
  "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पाँच": 5, "पांच": 5, "छह": 6, "सात": 7, "आठ": 8, "नौ": 9, "दस": 10, "आधा": 0.5,
};
