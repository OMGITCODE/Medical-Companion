"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BookmarkCheck, History, ImagePlus, Pencil, Play, Plus, Send, Square, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { ConfirmMedsCard } from "@/components/chat/confirm-meds-card";
import { MicButton } from "@/components/voice/mic-button";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useVoice, type VoiceMode } from "@/hooks/use-voice";
import type { AgentInterrupt, ConfirmMedsInterrupt, ConfirmedMed } from "@/lib/agent/schemas";
import { ChatRequestError, streamAgent } from "@/lib/chat-client";
import { cn } from "@/lib/utils";

type Msg = {
  id: string;
  role: "user" | "assistant";
  text: string;
  image?: string;
  streaming?: boolean;
  /** Readings / notes this reply saved to long-term memory. */
  saved?: string[];
};
type ThreadSummary = { threadId: string; title: string; createdAt: string };
type InputMode = "text" | "voice";

const HEARD_DELAY_MS = 2000;
const MAX_IMAGE_SIDE = 1600;

/** Downscale a photo to keep uploads small (and under the 5 MB API limit). */
async function imageToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

const uid = () => Math.random().toString(36).slice(2);

/** Minimal, safe markdown: **bold** only (rendered as React text, never as HTML). */
function RichText({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <strong key={i}>{p}</strong> : <span key={i}>{p}</span>))}
    </>
  );
}

export function ChatPanel({
  profile,
  voiceProvider,
}: {
  profile: { id: string; name: string; language: string; voiceSpeed: number; readRepliesAloud: boolean };
  voiceProvider: VoiceMode;
}) {
  const router = useRouter();
  const storageKey = `chat-thread:${profile.id}`;
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmMedsInterrupt | null>(null);
  const [heard, setHeard] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [threads, setThreads] = useState<ThreadSummary[] | null>(null);
  const heardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const voice = useVoice({
    profileId: profile.id,
    language: profile.language,
    voiceSpeed: profile.voiceSpeed,
    provider: voiceProvider,
    onError: (m) => toast.warning(m),
  });

  useEffect(() => {
    // Block body on purpose: newer browsers return a Promise from smooth scrollIntoView.
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, confirm]);

  /** Opens a saved conversation (messages + anything it is waiting for). */
  const loadThread = useCallback(
    async (id: string): Promise<boolean> => {
      const res = await fetch(`/api/profiles/${profile.id}/threads/${id}`);
      if (!res.ok) return false;
      const t = (await res.json()) as {
        threadId: string;
        messages: { id: string | null; role: "user" | "assistant"; text: string; hasImage: boolean }[];
        pendingInterrupt: AgentInterrupt | null;
      };
      const restored: Msg[] = t.messages.map((m) => ({
        id: m.id ?? uid(),
        role: m.role,
        text: m.hasImage && m.role === "user" ? `📷 ${m.text}` : m.text,
      }));
      if (t.pendingInterrupt?.kind === "missing_info") {
        restored.push({ id: uid(), role: "assistant", text: t.pendingInterrupt.question });
      }
      setConfirm(t.pendingInterrupt?.kind === "confirm_meds" ? t.pendingInterrupt : null);
      setThreadId(t.threadId);
      setMessages(restored);
      try {
        localStorage.setItem(storageKey, t.threadId);
      } catch {}
      return true;
    },
    [profile.id, storageKey],
  );

  // Restore the most recently used conversation for this profile, from any device (browser or phone app).
  // Falls back to the one this device remembers if the list can't be loaded.
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(storageKey);
    } catch {
      /* storage unavailable */
    }
    let cancelled = false;
    (async () => {
      let latest: string | null = null;
      try {
        const res = await fetch(`/api/profiles/${profile.id}/threads`);
        if (res.ok) latest = ((await res.json()) as { threads: ThreadSummary[] }).threads[0]?.threadId ?? null;
      } catch {
        /* offline: use the saved one */
      }
      const pick = latest ?? saved;
      if (!pick || cancelled) return;
      const ok = await loadThread(pick);
      if (!ok && pick === saved) {
        try {
          localStorage.removeItem(storageKey);
        } catch {}
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loadThread, profile.id, storageKey]);

  const rememberThread = useCallback(
    (id: string) => {
      setThreadId(id);
      try {
        localStorage.setItem(storageKey, id);
      } catch {}
    },
    [storageKey],
  );

  /** Shared event handling for chat and resume streams. */
  const run = useCallback(
    async (url: string, body: unknown, mode: InputMode) => {
      const replyId = uid();
      setMessages((m) => [...m, { id: replyId, role: "assistant", text: "", streaming: true }]);
      const setReply = (text: string, streaming = false) =>
        setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text, streaming } : x)));
      let spoken: string | null = null;
      try {
        let acc = "";
        await streamAgent(url, body, (e) => {
          if (e.type === "thread") rememberThread(e.threadId);
          else if (e.type === "token") {
            acc += e.text;
            setReply(acc, true);
          } else if (e.type === "interrupt") {
            if (e.interrupt.kind === "missing_info") {
              setReply(e.interrupt.question);
              spoken = e.interrupt.question;
            } else {
              setReply("I read these medicines. Please check them below.");
              setConfirm(e.interrupt);
              spoken = "Please check the medicines on the screen and tap Approve.";
            }
          } else if (e.type === "final") {
            setReply(e.text || acc); // final text is authoritative (guardrail may have changed it)
            spoken = e.text || acc;
            const saved = [...(e.savedMemory?.readings ?? []), ...(e.savedMemory?.notes ?? [])];
            if (saved.length > 0) {
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, saved } : x)));
              router.refresh(); // update the memory card on the page
            }
          } else if (e.type === "error") {
            setReply(e.message);
          }
        });
      } catch (err) {
        if (err instanceof ChatRequestError && err.code === "CONFIRMATION_PENDING") {
          const d = err.details as { interrupt?: ConfirmMedsInterrupt } | undefined;
          if (d?.interrupt) setConfirm(d.interrupt);
          setMessages((m) => m.filter((x) => x.id !== replyId));
          toast.info(err.message);
          return;
        }
        setReply(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      }
      if (spoken && (profile.readRepliesAloud || mode === "voice")) void voice.speak(spoken);
    },
    [profile.readRepliesAloud, rememberThread, router, voice],
  );

  const send = useCallback(
    async (text: string, mode: InputMode) => {
      const message = text.trim();
      if ((!message && !image) || busy) return;
      voice.stopSpeaking();
      setBusy(true);
      setMessages((m) => [...m, { id: uid(), role: "user", text: message || "Prescription photo", image: image ?? undefined }]);
      setInput("");
      const img = image;
      setImage(null);
      try {
        await run(
          `/api/profiles/${profile.id}/chat`,
          { message, threadId: threadId ?? undefined, inputMode: mode, image: img ?? undefined },
          mode,
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, image, profile.id, run, threadId, voice],
  );

  const decide = useCallback(
    async (decision: { action: "approve"; meds: ConfirmedMed[] } | { action: "cancel" }) => {
      if (!threadId) return;
      setBusy(true);
      setConfirm(null);
      setMessages((m) => [
        ...m,
        { id: uid(), role: "user", text: decision.action === "approve" ? "✔ Approved" : "✖ Cancelled" },
      ]);
      try {
        await run(`/api/profiles/${profile.id}/chat/resume`, { threadId, decision }, "text");
        if (decision.action === "approve") router.refresh(); // show the new medicines on the page
      } finally {
        setBusy(false);
      }
    },
    [profile.id, router, run, threadId],
  );

  // Voice: show "I heard: …" for 2 s with an Edit option, then send automatically.
  const onTranscript = useCallback(
    (text: string) => {
      setInput(text);
      setHeard(true);
      if (heardTimer.current) clearTimeout(heardTimer.current);
      heardTimer.current = setTimeout(() => {
        setHeard(false);
        void send(text, "voice");
      }, HEARD_DELAY_MS);
    },
    [send],
  );

  const editHeard = () => {
    if (heardTimer.current) clearTimeout(heardTimer.current);
    setHeard(false);
    inputRef.current?.focus();
  };

  const openHistory = async () => {
    setShowHistory(true);
    setThreads(null);
    try {
      const res = await fetch(`/api/profiles/${profile.id}/threads`);
      setThreads(res.ok ? ((await res.json()) as { threads: ThreadSummary[] }).threads : []);
    } catch {
      setThreads([]);
    }
  };

  const openThread = async (id: string) => {
    voice.stopSpeaking();
    if (await loadThread(id)) setShowHistory(false);
    else toast.error("Couldn't open that conversation.");
  };

  const removeThread = async (id: string) => {
    const res = await fetch(`/api/profiles/${profile.id}/threads/${id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("Couldn't delete that conversation.");
      return;
    }
    setThreads((ts) => ts?.filter((t) => t.threadId !== id) ?? null);
    if (id === threadId) newChat();
  };

  const newChat = () => {
    setThreadId(null);
    setMessages([]);
    setConfirm(null);
    try {
      localStorage.removeItem(storageKey);
    } catch {}
  };

  const onPickImage = async (file: File | undefined) => {
    if (!file) return;
    try {
      setImage(await imageToDataUrl(file));
    } catch {
      toast.error("Couldn't read that image. Please try another photo.");
    }
  };

  return (
    <section className="flex flex-col gap-4 rounded-xl border p-4" aria-label="Chat with the assistant">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold">Ask about {profile.name}&apos;s medicines</h2>
        <div className="flex gap-2">
          {voice.canReplay ? (
            voice.speaking ? (
              <Button variant="outline" size="xl" onClick={voice.stopSpeaking}>
                <Square aria-hidden /> Stop
              </Button>
            ) : (
              <Button variant="outline" size="xl" onClick={() => void voice.replay()}>
                <Play aria-hidden /> Replay
              </Button>
            )
          ) : null}
          <Button
            variant={showHistory ? "secondary" : "ghost"}
            size="xl"
            aria-expanded={showHistory}
            onClick={() => (showHistory ? setShowHistory(false) : void openHistory())}
            disabled={busy}
          >
            <History aria-hidden /> History
          </Button>
          <Button variant="ghost" size="xl" onClick={newChat} disabled={busy}>
            <Plus aria-hidden /> New chat
          </Button>
        </div>
      </div>

      {showHistory ? (
        <div className="rounded-lg border bg-muted/40 p-3" aria-label="Past conversations">
          {threads === null ? (
            <p className="text-base text-muted-foreground">Loading…</p>
          ) : threads.length === 0 ? (
            <p className="text-base text-muted-foreground">No past conversations yet.</p>
          ) : (
            <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
              {threads.map((t) => (
                <li key={t.threadId} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void openThread(t.threadId)}
                    className={cn(
                      "flex min-h-12 flex-1 flex-col items-start rounded-md px-3 py-2 text-left hover:bg-muted",
                      t.threadId === threadId && "bg-muted font-semibold",
                    )}
                  >
                    <span className="text-base">{t.title}</span>
                    <span className="text-sm text-muted-foreground">
                      {new Date(t.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    aria-label={`Delete conversation: ${t.title}`}
                    onClick={() => void removeThread(t.threadId)}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {voice.basicMode ? (
        <p className="w-fit rounded-md bg-muted px-3 py-1 text-sm text-muted-foreground">Basic voice mode</p>
      ) : null}

      <div className="flex max-h-[60vh] min-h-48 flex-col gap-3 overflow-y-auto" aria-live="polite">
        {messages.length === 0 ? (
          <p className="text-lg text-muted-foreground">
            Type or speak a question like &ldquo;Can she eat sweets?&rdquo;, or upload a prescription photo to add
            medicines.
          </p>
        ) : null}
        {messages.map((m) => (
          <div
            key={m.id}
            className={cn(
              "max-w-[85%] shrink-0 whitespace-pre-wrap rounded-2xl px-4 py-3 text-lg leading-relaxed",
              m.role === "user" ? "self-end bg-primary text-primary-foreground" : "self-start bg-muted",
            )}
          >
            {m.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={m.image} alt="Prescription" className="mb-2 max-h-48 rounded-md" />
            ) : null}
            {m.text ? <RichText text={m.text} /> : m.streaming ? "…" : ""}
            {m.saved?.length ? (
              <div className="mt-2 flex flex-wrap gap-2 whitespace-normal">
                {m.saved.map((s) => (
                  <span
                    key={s}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-sm font-medium text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
                  >
                    <BookmarkCheck className="size-4" aria-hidden /> Saved: {s}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ))}
        {confirm ? (
          <div className="shrink-0">
            <ConfirmMedsCard
              meds={confirm.meds}
              missing={confirm.missing}
              busy={busy}
              onApprove={(meds) => void decide({ action: "approve", meds })}
              onCancel={() => void decide({ action: "cancel" })}
            />
          </div>
        ) : null}
        <div ref={endRef} />
      </div>

      {image ? (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} alt="Selected prescription" className="h-20 rounded-md border" />
          <Button variant="ghost" size="xl" onClick={() => setImage(null)}>
            <X aria-hidden /> Remove photo
          </Button>
        </div>
      ) : null}

      {heard ? (
        <div className="flex items-center gap-3 rounded-md bg-amber-50 px-3 py-2 text-base text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <span>
            I heard: <strong>{input}</strong>
          </span>
          <Button variant="outline" size="lg" onClick={editHeard}>
            <Pencil aria-hidden /> Edit
          </Button>
        </div>
      ) : null}

      <form
        className="flex items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input, "text");
        }}
      >
        <MicButton
          state={voice.listenState}
          disabled={busy || confirm !== null}
          onStart={() => {
            voice.stopSpeaking();
            void voice.startListening(onTranscript);
          }}
          onStop={voice.stopListening}
        />
        <Textarea
          ref={inputRef}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (heard) editHeard();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(input, "text");
            }
          }}
          placeholder={confirm ? "Please approve or cancel the medicines above" : "Type your question…"}
          disabled={busy || confirm !== null}
          rows={2}
          className="min-h-16 flex-1 text-lg"
          aria-label="Message"
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void onPickImage(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="xl"
          aria-label="Upload prescription photo"
          disabled={busy || confirm !== null}
          onClick={() => fileRef.current?.click()}
        >
          <ImagePlus aria-hidden />
        </Button>
        <Button type="submit" size="xl" aria-label="Send" disabled={busy || confirm !== null || (!input.trim() && !image)}>
          <Send aria-hidden />
        </Button>
      </form>

      <p className="text-sm text-muted-foreground">Information only, not medical advice.</p>
    </section>
  );
}
