import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sealPhone, unsealPhone } from "@/lib/voice-agent/token";

describe("phone agent call token", () => {
  beforeEach(() => vi.stubEnv("AUTH_SECRET", "token-test-secret"));
  afterEach(() => vi.unstubAllEnvs());
  it("round-trips the phone number", async () => {
    expect(await unsealPhone(await sealPhone("+919876543210"))).toBe("+919876543210");
  });
  it("rejects tampered, empty, or foreign-key tokens", async () => {
    const token = await sealPhone("+919876543210");
    expect(await unsealPhone("")).toBeNull();
    expect(await unsealPhone(token.slice(0, -2) + "xx")).toBeNull();
    vi.stubEnv("AUTH_SECRET", "another-secret");
    expect(await unsealPhone(token)).toBeNull();
  });
});
