"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";

/** Two-step delete: first tap arms it, second tap confirms. */
export function DeleteProfileButton({
  name,
  action,
}: {
  name: string;
  action: () => Promise<void>;
}) {
  const [armed, setArmed] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!armed) {
    return (
      <Button variant="destructive" size="xl" className="self-start" onClick={() => setArmed(true)}>
        Delete {name}
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        variant="destructive"
        size="xl"
        disabled={pending}
        className="bg-destructive text-white hover:bg-destructive/90"
        onClick={() => startTransition(() => action())}
      >
        {pending ? "Deleting…" : `Yes, delete ${name} permanently`}
      </Button>
      <Button variant="outline" size="xl" disabled={pending} onClick={() => setArmed(false)}>
        Cancel
      </Button>
    </div>
  );
}
