import { describe, expect, it } from "vitest";
import { conditionsFor, findKnownFoods, isFoodQuestion, judgeFoods } from "@/lib/ivr/food";

const guides = [
  { condition: "Diabetes", aliases: ["diabetes"] },
  { condition: "High Cholesterol", aliases: ["high cholesterol", "cholesterol"] },
  { condition: "Asthma", aliases: ["asthma"] },
  { condition: "Kidney Disease", aliases: ["kidney disease"] },
];

describe("food verdicts", () => {
  it("finds foods in a spoken question, longest names first", () => {
    expect(findKnownFoods("I'm at the shop, should I eat jalebi?").map(f => f.name)).toEqual(["jalebi"]);
    expect(findKnownFoods("Can I have gulab jamun and brown rice?").map(f => f.name).sort()).toEqual(["brown rice", "gulab jamun"]);
    expect(findKnownFoods("Can I take metformin?")).toEqual([]);
  });

  it("says jalebi is best avoided with diabetes, and apple is fine in moderation", () => {
    const jalebi = judgeFoods(findKnownFoods("jalebi"), ["diabetes"], [])!;
    expect(jalebi).toContain("jalebi is best avoided");
    expect(jalebi).toContain("added sugar");
    const apple = judgeFoods(findKnownFoods("apple"), ["diabetes"], [])!;
    expect(apple).toContain("apple is fine in moderation");
    expect(apple).not.toContain("best avoided");
  });

  it("gives different answers for different foods with the same conditions", () => {
    const conds = ["high cholesterol", "asthma"];
    const jalebi = judgeFoods(findKnownFoods("jalebi"), conds, [])!;
    const apple = judgeFoods(findKnownFoods("apple"), conds, [])!;
    expect(jalebi).toContain("Overall, jalebi is best avoided");
    expect(apple).toContain("Overall, apple is a good choice");
    expect(apple).toContain("For asthma, there is no specific food rule");
  });

  it("flags kidney-specific foods for a clinician check", () => {
    expect(judgeFoods(findKnownFoods("banana"), ["kidney disease"], [])).toContain("check with your clinician");
  });

  it("puts a recorded allergy first and ignores 'none'", () => {
    expect(judgeFoods(findKnownFoods("peanuts"), ["diabetes"], ["peanut"])).toContain("allergy to peanut");
    expect(judgeFoods(findKnownFoods("apple"), ["diabetes"], ["none"])).not.toContain("allergy");
  });

  it("works for the chat without a database lookup (built-in condition names)", () => {
    expect(conditionsFor("Can I eat apple?", ["asthma", "high cholesterol"])).toEqual(["high cholesterol", "asthma"]);
    expect(conditionsFor("I have high BP, can I eat pickle?", [])).toEqual(["hypertension"]);
  });

  it("uses a named condition over the record, and spots food questions", () => {
    expect(conditionsFor("I have diabetes, can I eat jalebi?", ["asthma"], guides)).toEqual(["diabetes"]);
    expect(conditionsFor("Can I eat jalebi?", ["asthma", "high cholesterol"], guides)).toEqual(["high cholesterol", "asthma"]);
    expect(isFoodQuestion("Should I eat it or not?")).toBe(true);
    expect(isFoodQuestion("What are my medicines?")).toBe(false);
    expect(judgeFoods([], ["diabetes"], [])).toBeNull();
  });
});
