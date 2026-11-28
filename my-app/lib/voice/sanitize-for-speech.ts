/**
 * Turns an assistant answer (markdown) into plain text that sounds right when spoken:
 * no markdown, tables, emojis or URLs; units and clock times expanded
 * ("500mg" → "500 milligrams", "21:00" → "9 PM"). Used before every TTS call.
 */

export const MAX_SPOKEN_CHARS = 2500;

type Lang = "en" | "hi";

const UNITS: Record<string, { en: [string, string]; hi: string }> = {
  mg: { en: ["milligram", "milligrams"], hi: "मिलीग्राम" },
  mcg: { en: ["microgram", "micrograms"], hi: "माइक्रोग्राम" },
  µg: { en: ["microgram", "micrograms"], hi: "माइक्रोग्राम" },
  g: { en: ["gram", "grams"], hi: "ग्राम" },
  gm: { en: ["gram", "grams"], hi: "ग्राम" },
  kg: { en: ["kilogram", "kilograms"], hi: "किलोग्राम" },
  ml: { en: ["millilitre", "millilitres"], hi: "मिलीलीटर" },
  iu: { en: ["international unit", "international units"], hi: "इंटरनेशनल यूनिट" },
  "%": { en: ["percent", "percent"], hi: "प्रतिशत" },
};

function expandUnits(text: string, lang: Lang): string {
  // A number directly followed by a unit: "500mg", "500 mg", "2.5 ml", "10 IU", "5%".
  return text.replace(/(\d+(?:\.\d+)?)\s?(mg|mcg|µg|gm|g|kg|ml|iu|%)(?![a-z])/gi, (_m, num: string, unit: string) => {
    const u = UNITS[unit.toLowerCase()];
    if (!u) return `${num} ${unit}`;
    const word = lang === "hi" ? u.hi : Number(num) === 1 ? u.en[0] : u.en[1];
    return `${num} ${word}`;
  });
}

function expandTimes(text: string, lang: Lang): string {
  return text.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, (_m, hh: string, mm: string) => {
    const h = Number(hh);
    if (lang === "hi") return mm === "00" ? `${h} बजे` : `${h} बजकर ${Number(mm)} मिनट`;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    const suffix = h < 12 ? "AM" : "PM";
    return mm === "00" ? `${h12} ${suffix}` : `${h12}:${mm} ${suffix}`;
  });
}

function stripMarkdown(text: string): string {
  let t = text;
  t = t.replace(/```[\s\S]*?```/g, " "); // code blocks
  t = t.replace(/`([^`]*)`/g, "$1"); // inline code
  t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1"); // images -> alt text
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"); // links -> link text
  // Tables: drop separator rows, turn cells into a comma-separated sentence.
  t = t
    .split("\n")
    .filter((line) => !/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line))
    .map((line) =>
      /^\s*\|.*\|\s*$/.test(line)
        ? line
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((c) => c.trim())
            .filter(Boolean)
            .join(", ")
        : line,
    )
    .join("\n");
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, ""); // headings
  t = t.replace(/^\s{0,3}>\s?/gm, ""); // blockquotes
  t = t.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/gm, ""); // list markers
  t = t.replace(/(\*\*|__)(.+?)\1/g, "$2"); // bold
  t = t.replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, "$1$2"); // italics
  t = t.replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, ""); // horizontal rules
  return t;
}

function stripUrlsAndEmojis(text: string): string {
  return text
    .replace(/\bhttps?:\/\/\S+/gi, "")
    .replace(/\bwww\.\S+/gi, "")
    // Emoji, flags, skin tones, variation selectors, joiners, keycaps.
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}\u{20E3}]/gu, "");
}

/** Lines become sentences, so a list doesn't run together when spoken. */
function joinLines(text: string): string {
  return text
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((l) => (/[.!?।:;,]$/.test(l) ? l : `${l}.`))
    .join(" ");
}

export function sanitizeForSpeech(input: string, language = "en"): string {
  const lang: Lang = language === "hi" ? "hi" : "en";
  let t = input.replace(/\r\n?/g, "\n");
  t = stripMarkdown(t);
  t = stripUrlsAndEmojis(t);
  t = t.replace(/\be\.g\.\s?/gi, lang === "hi" ? "जैसे " : "for example ");
  t = t.replace(/\s&\s/g, lang === "hi" ? " और " : " and ");
  t = t.replace(/\/\s?day\b/gi, " per day");
  t = expandTimes(t, lang);
  t = expandUnits(t, lang);
  t = joinLines(t);
  t = t.replace(/\s+([.,!?;:])/g, "$1").replace(/([.!?])\1+/g, "$1").replace(/\s{2,}/g, " ").trim();
  if (t.length > MAX_SPOKEN_CHARS) {
    const cut = t.slice(0, MAX_SPOKEN_CHARS);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("। "));
    t = end > MAX_SPOKEN_CHARS / 2 ? cut.slice(0, end + 1) : cut;
  }
  return t;
}
