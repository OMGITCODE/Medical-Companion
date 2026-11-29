/**
 * Shown instantly while a signed-in page loads (Settings, a person's page, the family list…).
 * Without it the screen looked frozen until the server finished; it also lets Next.js prefetch pages.
 */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <div className="flex flex-col gap-3">
        <div className="h-9 w-56 animate-pulse rounded-md bg-muted" />
        <div className="h-5 w-80 max-w-full animate-pulse rounded-md bg-muted" />
      </div>
      <div className="h-40 w-full animate-pulse rounded-lg bg-muted" />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="h-28 animate-pulse rounded-lg bg-muted" />
        <div className="h-28 animate-pulse rounded-lg bg-muted" />
      </div>
    </div>
  );
}
