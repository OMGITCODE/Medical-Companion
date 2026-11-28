import { describe, expect, it } from "vitest";
import { conditionsFor, findKnownFoods, judgeFoods } from "@/lib/ivr/food";
import { recordText } from "@/lib/ivr/phone-answer";

const rashmi = {
  name: "Rashmi", conditions: ["jaundice", "typhoid"], allergies: ["apple", "milk", "soy", "chicken"],
  medications: [
    { name: "Liv-52", strength: "10 ml", frequency: "twice daily", timesOfDay: ["08:00", "21:00"], foodRelation: "AFTER_FOOD", indication: null },
    { name: "Becosules", strength: "600 mg", frequency: "once daily", timesOfDay: ["08:00"], foodRelation: "ANY", indication: null },
  ],
};

describe("phone answers grounded in the caller's record", () => {
  it("gives the model every scheduled medicine with its times and the real allergies", () => {
    const t = recordText(rashmi);
    expect(t).toContain("Liv-52, 10 ml, twice daily, at 08:00 and 21:00, after food");
    expect(t).toContain("Becosules, 600 mg, once daily, at 08:00");
    expect(t).toContain("Allergies: apple, milk, soy, chicken");
    expect(recordText({ ...rashmi, allergies: ["none"] })).toContain("Allergies: none recorded");
  });

  it("knows jaundice and typhoid and never says 'no conditions listed' when there are some", () => {
    expect(conditionsFor("Can I eat banana?", rashmi.conditions)).toEqual(["typhoid", "jaundice"]);
    const banana = judgeFoods(findKnownFoods("banana"), conditionsFor("banana", rashmi.conditions), rashmi.allergies)!;
    expect(banana).not.toContain("no conditions listed");
    expect(banana).toContain("For jaundice, banana is a good choice");
    const samosa = judgeFoods(findKnownFoods("samosa"), conditionsFor("samosa", rashmi.conditions), rashmi.allergies)!;
    expect(samosa).toContain("Overall, samosa is best avoided");
    expect(conditionsFor("what can I eat", ["migraine"])).toEqual(["migraine"]);
  });

  it("still puts allergies first", () => {
    expect(judgeFoods(findKnownFoods("apple"), ["typhoid"], rashmi.allergies)).toContain("allergy to apple");
  });
});
