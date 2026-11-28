import { ApiError } from "@/lib/errors";

/**
 * Fixed-window, in-memory rate limiter. Fine for a single Node instance (hackathon);
 * swap for Redis/Upstash when running more than one instance.
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number): void {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 10_000) {
      for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
    }
    return;
  }
  b.count += 1;
  if (b.count > limit) {
    const retryAfter = Math.ceil((b.resetAt - now) / 1000);
    throw new ApiError(429, "RATE_LIMITED", `Too many requests. Please wait ${retryAfter} seconds.`, { retryAfter });
  }
}
