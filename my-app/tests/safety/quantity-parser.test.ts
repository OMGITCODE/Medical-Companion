import { describe, expect, it } from "vitest";
import { parseQuantities } from "@/lib/safety/quantity-parser";

describe("parseQuantities", () => {
  it.each([
    ["Can I eat 100 g of sugar?", { amount: 100, unit: "g", item: "sugar", grams: 100 }],
    ["100g sugar", { amount: 100, unit: "g", item: "sugar", grams: 100 }],
    ["sugar 100 grams please", { amount: 100, unit: "g", item: "sugar", grams: 100 }],
    ["0.5 kg of sweets", { amount: 0.5, unit: "kg", item: "sweets", grams: 500 }],
    ["2 glasses of wine", { amount: 2, unit: "glass", item: "wine" }],
    ["a cup of tea", { amount: 1, unit: "cup", item: "tea" }],
    ["half a plate of halwa", { amount: 0.5, unit: "plate", item: "halwa" }],
    ["1/2 cup kheer", { amount: 0.5, unit: "cup", item: "kheer" }],
    ["3 spoons sugar in tea", { amount: 3, unit: "tsp", item: "sugar" }],
    ["two tablespoons of honey", { amount: 2, unit: "tbsp", item: "honey" }],
    ["330 ml of cola", { amount: 330, unit: "ml", item: "cola", ml: 330 }],
    ["a can of coke", { amount: 1, unit: "can", item: "coke" }],
    ["2 pegs of whisky", { amount: 2, unit: "peg", item: "whisky" }],
    ["a pinch of salt", { amount: 1, unit: "pinch", item: "salt" }],
  ])("%s", (text, expected) => {
    expect(parseQuantities(text)).toEqual([expect.objectContaining(expected)]);
  });

  it("parses counts without units", () => {
    expect(parseQuantities("two rasgullas")).toEqual([expect.objectContaining({ amount: 2, unit: null, item: "rasgullas" })]);
    expect(parseQuantities("a couple of beers")).toEqual([expect.objectContaining({ amount: 2, item: "beers" })]);
    expect(parseQuantities("a dozen jalebis")).toEqual([expect.objectContaining({ amount: 12, item: "jalebis" })]);
    expect(parseQuantities("gulab jamun")).toEqual([]);
  });

  it("parses multi-word items", () => {
    expect(parseQuantities("2 scoops of ice cream")).toEqual([
      expect.objectContaining({ amount: 2, unit: "scoop", item: "ice cream" }),
    ]);
  });

  it("finds several quantities in one sentence", () => {
    const q = parseQuantities("Can she have 2 laddoos and 1 glass of juice?");
    expect(q.map((x) => [x.amount, x.unit, x.item])).toEqual([
      [2, null, "laddoos"],
      [1, "glass", "juice"],
    ]);
  });

  it("handles Hindi numbers and units", () => {
    expect(parseQuantities("दो लड्डू खा सकती हूँ?")).toEqual([expect.objectContaining({ amount: 2, item: "लड्डू" })]);
    expect(parseQuantities("दो चम्मच चीनी")).toEqual([expect.objectContaining({ amount: 2, unit: "tsp", item: "चीनी" })]);
  });

  it("ignores things that are not quantities", () => {
    expect(parseQuantities("Can I eat sweets?")).toEqual([]);
    expect(parseQuantities("take metformin 2 times a day")).toEqual([]);
    expect(parseQuantities("a sweet")).toEqual([]);
  });
});
