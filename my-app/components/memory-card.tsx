"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Activity, Droplet, HeartPulse, NotebookPen, Thermometer, Trash2, Weight, Wind } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ReadingKindT } from "@/lib/memory/readings";

export type MemoryReadingView = { id: string; kind: ReadingKindT; label: string; display: string; when: string };
export type MemoryNoteView = { id: string; text: string; when: string };

const ICONS: Record<ReadingKindT, typeof Droplet> = {
  BLOOD_SUGAR: Droplet,
  BLOOD_PRESSURE: HeartPulse,
  PULSE: Activity,
  SPO2: Wind,
  WEIGHT: Weight,
  TEMPERATURE: Thermometer,
};

/** Long-term memory for one profile: latest vitals, recent readings and remembered notes. */
export function MemoryCard({
  profileId,
  name,
  latest,
  recent,
  notes,
}: {
  profileId: string;
  name: string;
  latest: MemoryReadingView[];
  recent: MemoryReadingView[];
  notes: MemoryNoteView[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState("");
  const [showAll, setShowAll] = useState(false);

  const remove = (kind: "readings" | "notes", id: string) =>
    startTransition(async () => {
      const res = await fetch(`/api/profiles/${profileId}/memory/${kind}/${id}`, { method: "DELETE" });
      if (!res.ok) toast.error("Couldn't delete that.");
      router.refresh();
    });

  const addNote = () =>
    startTransition(async () => {
      const text = note.trim();
      if (text.length < 3) return;
      const res = await fetch(`/api/profiles/${profileId}/memory`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "note", note: { text } }),
      });
      if (!res.ok) {
        toast.error("Couldn't save that note.");
        return;
      }
      setNote("");
      router.refresh();
    });

  const empty = latest.length === 0 && notes.length === 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-2xl">Health memory</CardTitle>
        <CardDescription className="text-base">
          Readings and important notes the assistant remembers for {name}. Tell it things like
          &ldquo;her fasting sugar was 140 today&rdquo; or &ldquo;BP 150/90&rdquo;.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {empty ? <p className="text-lg text-muted-foreground">Nothing remembered yet.</p> : null}

        {latest.length > 0 ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Latest readings">
            {latest.map((r) => {
              const Icon = ICONS[r.kind];
              return (
                <li key={r.id} className="flex items-start gap-3 rounded-lg border p-3">
                  <Icon className="mt-1 size-6 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="flex flex-col">
                    <span className="text-sm text-muted-foreground">Last {r.label.toLowerCase()}</span>
                    <span className="text-xl font-semibold">{r.display}</span>
                    <span className="text-sm text-muted-foreground">{r.when}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}

        {recent.length > 0 ? (
          <div className="flex flex-col gap-2">
            <Button variant="ghost" size="lg" className="self-start text-base" onClick={() => setShowAll((s) => !s)}>
              {showAll ? "Hide reading history" : `Show reading history (${recent.length})`}
            </Button>
            {showAll ? (
              <ul className="flex flex-col divide-y rounded-lg border">
                {recent.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2 text-base">
                    <span>
                      <strong>{r.label}</strong> {r.display}
                      <span className="text-muted-foreground"> · {r.when}</span>
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-lg"
                      disabled={pending}
                      aria-label={`Delete ${r.label} reading from ${r.when}`}
                      onClick={() => remove("readings", r.id)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 text-lg font-semibold">
            <NotebookPen className="size-5" aria-hidden /> Notes
          </h3>
          {notes.length > 0 ? (
            <ul className="flex flex-col divide-y rounded-lg border">
              {notes.map((n) => (
                <li key={n.id} className="flex items-center justify-between gap-3 px-3 py-2 text-base">
                  <span>
                    {n.text} <span className="text-muted-foreground">· {n.when}</span>
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    disabled={pending}
                    aria-label={`Delete note: ${n.text}`}
                    onClick={() => remove("notes", n.id)}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addNote();
            }}
          >
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add a note, e.g. Doctor said to walk 30 minutes daily"
              className="h-12 text-base"
              maxLength={300}
              aria-label="New note"
            />
            <Button type="submit" size="xl" disabled={pending || note.trim().length < 3}>
              Save
            </Button>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}
