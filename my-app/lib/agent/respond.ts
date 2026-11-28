import { NextResponse } from "next/server";
import type { AgentEvent } from "@/lib/agent/run";

const FRIENDLY_ERROR = "Sorry, something went wrong while answering. Please try again.";

function errorEvent(err: unknown): AgentEvent {
  console.error("[agent] run failed", err);
  return { type: "error", code: "AGENT_ERROR", message: FRIENDLY_ERROR };
}

/**
 * Turns agent events into either an SSE stream (web) or one JSON body (`stream: false`,
 * handy for the Android app). SSE format: `event: <type>\ndata: <json>\n\n`.
 */
export function agentResponse(threadId: string, events: AsyncGenerator<AgentEvent>, stream: boolean): Promise<Response> | Response {
  if (!stream) return collect(threadId, events);

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AgentEvent) =>
        controller.enqueue(encoder.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
      send({ type: "thread", threadId });
      try {
        for await (const e of events) send(e);
      } catch (err) {
        send(errorEvent(err));
      } finally {
        controller.close();
      }
    },
    async cancel() {
      await events.return(undefined);
    },
  });
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}

async function collect(threadId: string, events: AsyncGenerator<AgentEvent>): Promise<Response> {
  let streamed = "";
  try {
    for await (const e of events) {
      if (e.type === "token") streamed += e.text;
      if (e.type === "interrupt") return NextResponse.json({ threadId, interrupt: e.interrupt, text: null });
      if (e.type === "final") {
        return NextResponse.json({
          threadId,
          interrupt: null,
          text: e.text || streamed,
          intent: e.intent,
          safetyFlags: e.safetyFlags,
          savedMemory: e.savedMemory,
        });
      }
    }
  } catch (err) {
    const e = errorEvent(err);
    if (e.type === "error") {
      return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: 502 });
    }
  }
  return NextResponse.json({ error: { code: "AGENT_ERROR", message: FRIENDLY_ERROR } }, { status: 502 });
}
