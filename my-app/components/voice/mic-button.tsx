"use client";

import { Loader2, Mic, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ListenState } from "@/hooks/use-voice";

/** Large push-to-talk button: tap to start, tap again to stop. Pulses while recording. */
export function MicButton({
  state,
  onStart,
  onStop,
  disabled,
}: {
  state: ListenState;
  onStart: () => void;
  onStop: () => void;
  disabled?: boolean;
}) {
  const recording = state === "recording";
  const busy = state === "transcribing";
  return (
    <div className="relative inline-flex">
      {recording ? (
        <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-red-500/40" />
      ) : null}
      <button
        type="button"
        onClick={recording ? onStop : onStart}
        disabled={disabled || busy}
        aria-pressed={recording}
        aria-label={recording ? "Stop recording" : busy ? "Transcribing" : "Start speaking"}
        className={cn(
          "relative inline-flex size-16 shrink-0 items-center justify-center rounded-full text-white shadow-md transition-colors",
          "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-50",
          recording ? "bg-red-600 hover:bg-red-700" : "bg-primary hover:bg-primary/85",
        )}
      >
        {busy ? (
          <Loader2 className="size-7 animate-spin" aria-hidden />
        ) : recording ? (
          <Square className="size-6 fill-current" aria-hidden />
        ) : (
          <Mic className="size-7" aria-hidden />
        )}
      </button>
    </div>
  );
}
