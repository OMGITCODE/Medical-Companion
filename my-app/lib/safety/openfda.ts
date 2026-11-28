/**
 * OpenFDA drug label lookup (https://api.fda.gov/drug/label.json).
 * 5 s timeout, in-memory cache, and a graceful fallback: any failure returns null and
 * the deterministic rules still apply. Labels are US labels; Indian brand names are
 * mapped to generics first (lib/safety/lexicon.ts).
 */
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import type { SafetyFlag } from "@/lib/agent/schemas";

export const OPENFDA_URL = "https://api.fda.gov/drug/label.json";
export const OPENFDA_TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SECTION_CHARS = 6_000;

export type DrugLabel = {
  query: string;
  genericName: string | null;
  brandName: string | null;
  interactions: string | null;
  warnings: string | null;
};

export interface DrugInfoClient {
  getLabel(name: string, signal?: AbortSignal): Promise<DrugLabel | null>;
}

const labelResultSchema = z.object({
  results: z
    .array(
      z.object({
        openfda: z
          .object({ generic_name: z.array(z.string()).optional(), brand_name: z.array(z.string()).optional() })
          .optional(),
        drug_interactions: z.array(z.string()).optional(),
        warnings: z.array(z.string()).optional(),
        warnings_and_cautions: z.array(z.string()).optional(),
        boxed_warning: z.array(z.string()).optional(),
      }),
    )
    .default([]),
});

function cleanName(name: string): string | null {
  const n = name.toLowerCase().replace(/[^a-z0-9 -]/g, " ").replace(/\s+/g, " ").trim();
  return n.length >= 3 && n.length <= 40 ? n : null;
}

function joinSection(parts: string[] | undefined): string | null {
  if (!parts || parts.length === 0) return null;
  return parts.join(" ").replace(/\s+/g, " ").slice(0, MAX_SECTION_CHARS);
}

export function createOpenFdaClient(opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}): DrugInfoClient {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? OPENFDA_TIMEOUT_MS;
  const cache = new Map<string, { at: number; label: DrugLabel | null }>();

  return {
    async getLabel(name, signal) {
      const q = cleanName(name);
      if (!q) return null;
      const hit = cache.get(q);
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.label;

      const enc = encodeURIComponent(`"${q}"`);
      const url = `${OPENFDA_URL}?search=openfda.generic_name:${enc}+openfda.brand_name:${enc}&limit=5`;
      const timeout = AbortSignal.timeout(timeoutMs);
      try {
        const res = await fetchImpl(url, {
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          headers: { accept: "application/json" },
        });
        if (res.status === 404) {
          cache.set(q, { at: Date.now(), label: null }); // "No matches found!"
          return null;
        }
        if (!res.ok) throw new Error(`OpenFDA HTTP ${res.status}`);
        const parsed = labelResultSchema.safeParse(await res.json());
        if (!parsed.success || parsed.data.results.length === 0) return null;
        // Prefer a single-ingredient label ("METFORMIN HYDROCHLORIDE" over "SITAGLIPTIN AND METFORMIN …").
        const results = parsed.data.results;
        const best =
          results.find((r) => {
            const g = r.openfda?.generic_name?.[0]?.toLowerCase() ?? "";
            return g.includes(q) && !g.includes(" and ");
          }) ?? results[0];
        const label: DrugLabel = {
          query: q,
          genericName: best.openfda?.generic_name?.[0] ?? null,
          brandName: best.openfda?.brand_name?.[0] ?? null,
          interactions: joinSection(best.drug_interactions),
          warnings: joinSection([
            ...(best.boxed_warning ?? []),
            ...(best.warnings ?? []),
            ...(best.warnings_and_cautions ?? []),
          ]),
        };
        cache.set(q, { at: Date.now(), label });
        return label;
      } catch (err) {
        // Timeout, offline, rate-limited, bad JSON: fall back silently (not cached, so it can recover).
        console.warn(`[openfda] lookup failed for "${q}":`, err instanceof Error ? err.message : err);
        return null;
      }
    },
  };
}

/** Sentence around the first mention of `term` in `text` (for LLM context / UI). */
export function snippetAround(text: string, term: string, radius = 160): string | null {
  const idx = text.toLowerCase().search(new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"));
  if (idx < 0) return null;
  const start = Math.max(0, idx - radius);
  const end = Math.min(text.length, idx + term.length + radius);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

export type LabelCheck = { flags: SafetyFlag[]; notes: string[] };

/**
 * Deterministic use of label text: if drug A's official interactions section mentions B
 * (another medicine or alcohol/grapefruit from the question), raise a WARN flag.
 * Never lowers anything the rules engine set; flags are merged by the caller.
 */
export async function checkLabelInteractions(
  client: DrugInfoClient,
  input: {
    /** Drugs whose labels to read (ingredients or names), at most 4 are looked up. */
    lookup: string[];
    /** Terms to look for inside those labels, with a display name. */
    terms: { term: string; display: string }[];
    language: string;
  },
  signal?: AbortSignal,
): Promise<LabelCheck> {
  const names = [...new Set(input.lookup.map((n) => n.toLowerCase()))].slice(0, 4);
  if (names.length === 0 || input.terms.length === 0) return { flags: [], notes: [] };
  const labels = await Promise.all(names.map((n) => client.getLabel(n, signal)));
  const flags: SafetyFlag[] = [];
  const notes: string[] = [];

  labels.forEach((label, i) => {
    if (!label) return; // not found or lookup failed: the rules engine still applies
    const text = `${label.interactions ?? ""} ${label.warnings ?? ""}`;
    for (const { term, display } of input.terms) {
      if (term === names[i]) continue;
      const snip = snippetAround(text, term);
      if (!snip) continue;
      flags.push({
        ruleId: `openfda:${names[i]}:${term}`,
        severity: "WARN",
        message:
          input.language === "hi"
            ? `${cap(names[i])} की आधिकारिक दवा जानकारी (US FDA) में ${display} के साथ असर के बारे में चेतावनी है।`
            : `The official US label for ${names[i]} mentions ${display} in its interactions or warnings.`,
      });
      notes.push(`FDA label for ${names[i]}: ${snip}`);
    }
  });
  return { flags, notes: notes.slice(0, 4) };
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * The same lookup exposed as a LangChain tool, for agents that call tools.
 * (Our safetyCheck node calls the client directly so the check stays deterministic.)
 */
export function createOpenFdaTool(client: DrugInfoClient = createOpenFdaClient()) {
  return tool(
    async ({ drugName }) => {
      const label = await client.getLabel(drugName);
      if (!label) return "No label found (or the drug database is unavailable).";
      return JSON.stringify({
        genericName: label.genericName,
        brandName: label.brandName,
        interactions: label.interactions?.slice(0, 1500) ?? null,
      });
    },
    {
      name: "openfda_drug_label",
      description: "Look up the official US FDA label for a drug and return its drug-interactions section.",
      schema: z.object({ drugName: z.string().min(3).max(40).describe("Generic or brand name, e.g. 'metformin'") }),
    },
  );
}
