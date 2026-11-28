import { describe, expect, it, vi } from "vitest";
import { checkLabelInteractions, createOpenFdaClient, createOpenFdaTool, snippetAround, type DrugLabel } from "@/lib/safety/openfda";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const METFORMIN_RESULTS = {
  results: [
    {
      openfda: { generic_name: ["SITAGLIPTIN AND METFORMIN HYDROCHLORIDE"], brand_name: ["JANUMET"] },
      drug_interactions: ["combo label"],
    },
    {
      openfda: { generic_name: ["METFORMIN HYDROCHLORIDE"], brand_name: ["GLUCOPHAGE"] },
      drug_interactions: ["7 DRUG INTERACTIONS Alcohol is known to potentiate the effect of metformin on lactate metabolism."],
      warnings: ["Lactic acidosis warning."],
    },
  ],
};

describe("OpenFDA client", () => {
  it("builds the search URL and prefers a single-ingredient label", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(METFORMIN_RESULTS));
    const client = createOpenFdaClient({ fetchImpl });
    const label = await client.getLabel("Metformin");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const url = String(fetchImpl.mock.calls[0]?.[0 as never]);
    expect(url).toContain("https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22metformin%22");
    expect(url).toContain("+openfda.brand_name:%22metformin%22&limit=5");
    expect(label).toMatchObject({ genericName: "METFORMIN HYDROCHLORIDE", brandName: "GLUCOPHAGE" });
    expect(label?.interactions).toContain("Alcohol");
  });

  it("caches results", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(METFORMIN_RESULTS));
    const client = createOpenFdaClient({ fetchImpl });
    await client.getLabel("metformin");
    await client.getLabel("METFORMIN");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("returns null on 404 (no match)", async () => {
    const client = createOpenFdaClient({ fetchImpl: async () => jsonResponse({ error: { code: "NOT_FOUND" } }, 404) });
    expect(await client.getLabel("notadrug")).toBeNull();
  });

  it("falls back to null on server errors, bad JSON and network failures", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await createOpenFdaClient({ fetchImpl: async () => jsonResponse({}, 500) }).getLabel("metformin")).toBeNull();
    expect(
      await createOpenFdaClient({ fetchImpl: async () => new Response("<html>", { status: 200 }) }).getLabel("metformin"),
    ).toBeNull();
    expect(
      await createOpenFdaClient({
        fetchImpl: async () => {
          throw new TypeError("fetch failed");
        },
      }).getLabel("metformin"),
    ).toBeNull();
  });

  it("times out after the configured limit", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const slow: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    const started = Date.now();
    const label = await createOpenFdaClient({ fetchImpl: slow, timeoutMs: 50 }).getLabel("metformin");
    expect(label).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("rejects junk names without calling the API", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(METFORMIN_RESULTS));
    const client = createOpenFdaClient({ fetchImpl });
    expect(await client.getLabel("x")).toBeNull();
    expect(await client.getLabel("a".repeat(60))).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("is also exposed as a LangChain tool", async () => {
    const tool = createOpenFdaTool(createOpenFdaClient({ fetchImpl: async () => jsonResponse(METFORMIN_RESULTS) }));
    expect(tool.name).toBe("openfda_drug_label");
    const out = await tool.invoke({ drugName: "metformin" });
    expect(String(out)).toContain("METFORMIN HYDROCHLORIDE");
  });
});

describe("checkLabelInteractions", () => {
  const label = (interactions: string): DrugLabel => ({
    query: "x",
    genericName: null,
    brandName: null,
    interactions,
    warnings: null,
  });

  it("raises a WARN when a label mentions the other term, with a snippet note", async () => {
    const client = { getLabel: async (n: string) => (n === "metformin" ? label("Alcohol is known to potentiate metformin.") : null) };
    const res = await checkLabelInteractions(client, {
      lookup: ["metformin"],
      terms: [{ term: "alcohol", display: "alcohol" }],
      language: "en",
    });
    expect(res.flags).toEqual([
      expect.objectContaining({ severity: "WARN", message: "The official US label for metformin mentions alcohol in its interactions or warnings." }),
    ]);
    expect(res.notes[0]).toContain("Alcohol is known to potentiate");
  });

  it("returns nothing when labels are missing (graceful fallback)", async () => {
    const res = await checkLabelInteractions({ getLabel: async () => null }, {
      lookup: ["metformin"],
      terms: [{ term: "alcohol", display: "alcohol" }],
      language: "en",
    });
    expect(res).toEqual({ flags: [], notes: [] });
  });

  it("looks up at most 4 drugs", async () => {
    const getLabel = vi.fn(async () => null);
    await checkLabelInteractions({ getLabel }, {
      lookup: ["a1a", "b2b", "c3c", "d4d", "e5e", "f6f"],
      terms: [{ term: "alcohol", display: "alcohol" }],
      language: "en",
    });
    expect(getLabel).toHaveBeenCalledTimes(4);
  });

  it("snippetAround finds the sentence around a term", () => {
    expect(snippetAround("aaa. Grapefruit juice raises levels. bbb", "grapefruit", 10)).toContain("Grapefruit");
    expect(snippetAround("nothing here", "grapefruit")).toBeNull();
  });
});
