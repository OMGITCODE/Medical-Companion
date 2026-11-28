"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Asks the phone agent to ring the account's registered mobile number. */
export function CallMeButton({ profileId }: { profileId: string }) {
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  async function call() {
    setPending(true);
    setStatus("");
    try {
      const res = await fetch(`/api/profiles/${profileId}/call`, { method: "POST" });
      const body = await res.json().catch(() => null);
      setStatus(res.ok ? "Calling your registered number now." : body?.error?.message ?? "The call could not be started.");
    } catch {
      setStatus("The call could not be started.");
    } finally {
      setPending(false);
    }
  }
  return <section className="flex flex-col gap-3 rounded-lg border p-5">
    <h2 className="text-xl font-semibold">Phone assistant</h2>
    <p>Get a call from the phone assistant on your registered mobile number. You will need this profile&apos;s telephone PIN.</p>
    <Button type="button" onClick={call} disabled={pending}>{pending ? "Starting call…" : "Call me now"}</Button>
    <p role="status">{status}</p>
  </section>;
}
