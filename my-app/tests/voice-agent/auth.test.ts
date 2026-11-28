import { afterEach, describe, expect, it, vi } from "vitest";
import { authorized, SECRET_HEADER } from "@/lib/voice-agent/calls";

const req = (secret?: string) =>
  new Request("https://example.test/api/voice-agent/init", { method: "POST", headers: secret === undefined ? {} : { [SECRET_HEADER]: secret } });

describe("phone agent webhook secret", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("rejects everything when no secret is configured", () => {
    vi.stubEnv("ELEVENLABS_AGENT_SECRET", "");
    expect(authorized(req(""))).toBe(false);
  });
  it("accepts only the exact secret", () => {
    vi.stubEnv("ELEVENLABS_AGENT_SECRET", "s3cret-value");
    expect(authorized(req("s3cret-value"))).toBe(true);
    expect(authorized(req("s3cret-valu"))).toBe(false);
    expect(authorized(req())).toBe(false);
  });
});
