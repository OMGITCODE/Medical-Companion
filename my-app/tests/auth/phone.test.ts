import { describe, expect, it } from "vitest";
import { signupSchema } from "@/lib/validation/auth";
import { formatPhone, normalizePhone } from "@/lib/validation/phone";

describe("normalizePhone", () => {
  it.each([
    ["9876543210", "+919876543210"],
    ["98765 43210", "+919876543210"],
    ["098765-43210", "+919876543210"],
    ["919876543210", "+919876543210"],
    ["+91 98765 43210", "+919876543210"],
    ["0091 9876543210", "+919876543210"],
    ["(+91) 98765-43210", "+919876543210"],
    ["+1 415 555 0100", "+14155550100"],
    ["+44 7911 123456", "+447911123456"],
  ])("%s -> %s", (input, out) => {
    expect(normalizePhone(input)).toBe(out);
  });

  it.each(["", "12345", "1234567890", "+91 12345 67890", "98765", "abc9876543210", "+0 123456789", "+91 98765 432100"])(
    "rejects %j",
    (input) => {
      expect(normalizePhone(input)).toBeNull();
    },
  );

  it("formats Indian numbers for display", () => {
    expect(formatPhone("+919876543210")).toBe("+91 98765 43210");
    expect(formatPhone("+14155550100")).toBe("+14155550100");
    expect(formatPhone(null)).toBe("");
  });
});

describe("signupSchema phone", () => {
  const base = { name: "Asha", email: "asha@example.com", password: "password123" };
  it("normalises the number", () => {
    expect(signupSchema.parse({ ...base, phone: "98765 43210" }).phone).toBe("+919876543210");
  });
  it("requires it", () => {
    expect(signupSchema.safeParse(base).success).toBe(false);
    expect(signupSchema.safeParse({ ...base, phone: "  " }).success).toBe(false);
  });
  it("gives a friendly error", () => {
    const r = signupSchema.safeParse({ ...base, phone: "12345" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toMatch(/valid mobile number/);
  });
});
