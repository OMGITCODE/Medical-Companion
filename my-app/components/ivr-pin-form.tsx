"use client";
import { useActionState } from "react";
import { setTelephonePin } from "@/app/(app)/profiles/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function IvrPinForm({ profileId }: { profileId: string }) {
  const [message, action, pending] = useActionState(setTelephonePin.bind(null, profileId), "");
  return <form action={action} className="flex flex-col gap-3 rounded-lg border p-5">
    <label htmlFor="ivrPin" className="text-xl font-semibold">Telephone PIN</label>
    <p>Set a six digit PIN for this person to access their records by phone.</p>
    <Input id="ivrPin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="new-password" />
    <Button disabled={pending}>Save telephone PIN</Button>
    <p role="status">{message}</p>
  </form>;
}
