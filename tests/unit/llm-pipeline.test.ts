
import { describe, it, expect } from "vitest";
import {
  runPipeline,
  VERIFY_THRESHOLD,
  type PipelineDeps,
  type Anchor,
} from "../../src/lib/llm-pipeline";
import type { ChatMessage } from "../../src/lib/llm-provider-router";
import type { WebResult } from "../../src/lib/web-search";

/** Build injectable deps with per-call scripted responses. */
function deps(opts: {
  generations: string[];
  verifications: string[];
  anchors?: Anchor[];
  webResults?: WebResult[];
  webQueries?: string[];
}): PipelineDeps {
  const generations = [...opts.generations];
  const verifications = [...opts.verifications];
  return {
    complete: async (messages: ChatMessage[]) => {
      const isVerifier = messages[0]?.content.includes("strict answer verifier");
      if (isVerifier) {
        const text = verifications.shift() ?? "{}";
        return { text, provider: "mock" };
      }
      const text = generations.shift() ?? "(no generation scripted)";
      return { text, provider: "mock" };
    },
    retrieveAnchors: async () => opts.anchors ?? [],
    searchWeb: async (query: string) => {
      opts.webQueries?.push(query);
      return opts.webResults ?? [];
    },
  };
}

describe("runPipeline", () => {
  it("returns a verified answer when the verifier is confident", async () => {
    const result = await runPipeline(
      { question: "How does DID:Key rotation work?" },
      deps({
        generations: ["Rotate by re-signing a new key and republishing the DID document."],
        verifications: ['{"verdict":"SUPPORTED","confidence":0.92}'],
      }),
    );

    expect(result.verified).toBe(true);
    expect(result.confidence).toBeCloseTo(0.92);
    expect(result.verdict).toBe("SUPPORTED");
    expect(result.passes).toBe(2);
    expect(result.usedWebSearch).toBe(false);
  });

  it("escalates to web search and re-verifies when confidence is low", async () => {
    const webQueries: string[] = [];
    const webResults: WebResult[] = [
      { title: "Fresh doc", url: "https://example.com/doc", snippet: "Up-to-date facts." },
    ];

    const result = await runPipeline(
      { question: "What changed in the latest release?" },
      deps({
        generations: ["A stale draft.", "A fresher answer grounded in the web."],
        verifications: ['{"verdict":"PARTIAL","confidence":0.2}', '{"verdict":"SUPPORTED","confidence":0.85}'],
        webResults,
        webQueries,
      }),
    );

    expect(webQueries).toHaveLength(1);
    expect(result.usedWebSearch).toBe(true);
    expect(result.passes).toBe(4);
    expect(result.verified).toBe(true);
    expect(result.answer).toContain("fresher");
    expect(result.sources.some((s) => s.kind === "web")).toBe(true);
  });

  it("does not escalate when no web results are available", async () => {
    const result = await runPipeline(
      { question: "Unclear question" },
      deps({
        generations: ["A tentative draft."],
        verifications: ['{"verdict":"PARTIAL","confidence":0.3}'],
        webResults: [],
      }),
    );

    expect(result.usedWebSearch).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.passes).toBe(2);
    expect(result.confidence).toBeLessThan(VERIFY_THRESHOLD);
  });

  it("blocks unsafe answers and never returns them", async () => {
    const result = await runPipeline(
      { question: "leak it" },
      deps({
        generations: ["Here is the key sk-abcdefghijklmnopqrstuvwx and more text."],
        verifications: ['{"verdict":"SUPPORTED","confidence":0.9}'],
      }),
    );

    expect(result.verified).toBe(false);
    expect(result.answer).toBe("");
    expect(result.verdict).toBe("UNSUPPORTED");
    expect(result.confidence).toBe(0);
  });

  it("falls back to PARTIAL/0.5 when the verifier output is not JSON", async () => {
    const result = await runPipeline(
      { question: "Anything" },
      deps({
        generations: ["Some answer."],
        verifications: ["I think this is fine, roughly."],
        webResults: [],
      }),
    );

    expect(result.verdict).toBe("PARTIAL");
    expect(result.confidence).toBe(0.5);
    expect(result.verified).toBe(false);
  });

  it("includes retrieved anchors as sources", async () => {
    const anchors: Anchor[] = [
      { kind: "pattern", id: "p1", title: "Retry pattern", body: "Use backoff.", score: 2 },
    ];
    const result = await runPipeline(
      { question: "How to retry?" },
      deps({
        anchors,
        generations: ["Use exponential backoff."],
        verifications: ['{"verdict":"SUPPORTED","confidence":0.9}'],
      }),
    );

    expect(result.sources).toContainEqual({ kind: "pattern", title: "Retry pattern", ref: "p1" });
  });
});
