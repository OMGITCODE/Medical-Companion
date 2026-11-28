import { describe, expect, it } from "vitest";
import { MAX_SPOKEN_CHARS, sanitizeForSpeech } from "@/lib/voice/sanitize-for-speech";

describe("sanitizeForSpeech", () => {
  it("expands units", () => {
    expect(sanitizeForSpeech("Take Metformin 500mg")).toBe("Take Metformin 500 milligrams.");
    expect(sanitizeForSpeech("1 mg and 2.5 ml and 250 mcg")).toBe("1 milligram and 2.5 millilitres and 250 micrograms.");
    expect(sanitizeForSpeech("10 IU, 5% and 100 g")).toBe("10 international units, 5 percent and 100 grams.");
  });

  it("does not touch words that merely start with a unit", () => {
    expect(sanitizeForSpeech("5 glasses of water")).toBe("5 glasses of water.");
  });

  it("reads clock times naturally", () => {
    expect(sanitizeForSpeech("Take it at 07:30 and 21:00")).toBe("Take it at 7:30 AM and 9 PM.");
    expect(sanitizeForSpeech("12:00 and 00:15")).toBe("12 PM and 12:15 AM.");
    expect(sanitizeForSpeech("08:00", "hi")).toBe("8 बजे.");
  });

  it("strips markdown", () => {
    const md = "## Important\n**Avoid** _alcohol_.\n- Take after food\n- Drink water\n> Ask your doctor";
    expect(sanitizeForSpeech(md)).toBe("Important. Avoid alcohol. Take after food. Drink water. Ask your doctor.");
  });

  it("turns each table row into a sentence", () => {
    const table = "| Medicine | Time |\n|---|---|\n| Metformin | 08:00 |\n| Amlodipine | 21:00 |";
    expect(sanitizeForSpeech(table)).toBe("Medicine, Time. Metformin, 8 AM. Amlodipine, 9 PM.");
  });

  it("removes URLs and emojis, keeps link text", () => {
    expect(sanitizeForSpeech("See [the label](https://fda.gov/x) 💊✅ or www.example.com")).toBe("See the label or.");
    expect(sanitizeForSpeech("⚠️ Careful 👍🏽")).toBe("Careful.");
  });

  it("expands common shorthand", () => {
    expect(sanitizeForSpeech("e.g. rice & dal, 2 tablets/day")).toBe("for example rice and dal, 2 tablets per day.");
  });

  it("uses Hindi unit words for Hindi profiles", () => {
    expect(sanitizeForSpeech("मेटफॉर्मिन 500mg", "hi")).toBe("मेटफॉर्मिन 500 मिलीग्राम.");
  });

  it("keeps Hindi sentence endings", () => {
    expect(sanitizeForSpeech("खाने के बाद लें।\nपानी पिएँ।", "hi")).toBe("खाने के बाद लें। पानी पिएँ।");
  });

  it("caps very long text at a sentence boundary", () => {
    const long = "This is a sentence. ".repeat(400);
    const out = sanitizeForSpeech(long);
    expect(out.length).toBeLessThanOrEqual(MAX_SPOKEN_CHARS);
    expect(out.endsWith(".")).toBe(true);
  });

  it("returns empty for formatting-only input", () => {
    expect(sanitizeForSpeech("---\n💊")).toBe("");
  });
});
