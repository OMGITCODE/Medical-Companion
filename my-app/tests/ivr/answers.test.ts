import { describe, expect, it } from "vitest";
import { answerQuestion } from "@/lib/ivr/answers";

const guides = [
  { condition: "Diabetes", aliases: ["diabetes"], diet: "Limit sweets and added sugar.", source: "s" },
  { condition: "High Cholesterol", aliases: ["high cholesterol", "cholesterol"], diet: "Limit deep-fried snacks.", source: "s" },
  { condition: "Asthma", aliases: ["asthma"], diet: "Avoid trigger foods.", source: "s" },
];
const record = (conditions: string[], name?: string) => ({ name, conditions, allergies: [], medications: [] });

describe("phone answers", () => {
  it("combines guidance for every recorded condition instead of asking which one", () => {
    const a = answerQuestion("Can I eat samosa and jalebi?", record(["asthma", "high cholesterol"]), guides);
    expect(a).toContain("High Cholesterol. Limit deep-fried snacks.");
    expect(a).toContain("Asthma. Avoid trigger foods.");
    expect(a).not.toContain("Which condition");
  });
  it("uses only the condition the caller names", () => {
    const a = answerQuestion("With diabetes, can I eat jalebi?", record(["high cholesterol"]), guides);
    expect(a).toContain("Diabetes");
    expect(a).not.toContain("High Cholesterol");
  });
  it("says when recorded conditions have no saved guidance", () => {
    expect(answerQuestion("What should I eat?", record(["migraine"]), guides)).toContain("Your record lists migraine");
  });
  it("tells a verified caller their profile name", () => {
    expect(answerQuestion("Which name am I saved with?", record([], "Vivek"), guides)).toContain("profile for Vivek");
    expect(answerQuestion("Which name am I saved with?", record([]), guides)).not.toContain("profile for");
  });
});
