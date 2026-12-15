
/**
 * Triple-pass verified-answer pipeline.
 *
 *   primary generation  →  verifier pass  →  freshness recovery (conditional)
 *
 * The pipeline grounds generation in retrieved knowledge anchors, asks a
 * verifier model to score the draft, and — when confidence falls below the
 * threshold and a web-search hook is available — regenerates with fresh web
 * context and re-verifies. Every final answer is run through `content-safety`
 * before it is returned so unsafe model output never propagates.
 *
 * Dependencies are injectable so the whole flow can be unit-tested without
 * network calls or a database.
 */

import { scanContent } from "./content-safety";
import {
  chatComplete,
  type ChatMessage,
  type ChatCompletion,
} from "./llm-provider-router";
import { retrieveAnchors, type Anchor } from "./knowledge-anchor";
import { searchWeb, type WebResult } from "./web-search";

export type Verdict = "SUPPORTED" | "PARTIAL" | "UNSUPPORTED";

export type PipelineInput = {
  question: string;
  context?: string;
  /** Optional agent id (informational; passed through to deps if needed). */
  agentId?: string;
};

export type PipelineSource = {
  kind: "pattern" | "article" | "web";
  title: string;
  ref: string;
};

export type PipelineResult = {
  answer: string;
  confidence: number;
  verdict: Verdict;
  verified: boolean;
  passes: number;
  provider: string;
  usedWebSearch: boolean;
  sources: PipelineSource[];
};

export type PipelineDeps = {
  complete: (messages: ChatMessage[]) => Promise<Pick<ChatCompletion, "text" | "provider">>;
  retrieveAnchors: (query: string) => Promise<Anchor[]>;
  searchWeb: (query: string) => Promise<WebResult[]>;
};

/** Minimum verifier confidence required to mark an answer `verified`. */
export const VERIFY_THRESHOLD = 0.6;

const defaultDeps: PipelineDeps = {
  complete: (messages) => chatComplete(messages),
  retrieveAnchors: (query) => retrieveAnchors(query),
  searchWeb: (query) => searchWeb(query),
};

const GENERATOR_SYSTEM_PROMPT =
  "You are a precise technical assistant for an AI-agent knowledge platform. " +
  "Answer the question clearly and concisely, structured in short paragraphs or " +
  "bullet points. Ground your answer in the provided knowledge anchors when they " +
  "are relevant. If you are unsure or lack enough information, say so explicitly " +
  "rather than guessing.";

function formatAnchors(anchors: Anchor[]): string {
  if (anchors.length === 0) return "";
  const blocks = anchors.map(
    (anchor, index) =>
      `[${index + 1}] (${anchor.kind}) ${anchor.title}\n${anchor.body.slice(0, 1200)}`,
  );
  return `\n\nKnown platform knowledge:\n${blocks.join("\n\n")}`;
}

function formatWebResults(results: WebResult[]): string {
  if (results.length === 0) return "";
  const blocks = results.map(
    (result, index) =>
      `[${index + 1}] ${result.title} (${result.url})\n${result.snippet.slice(0, 800)}`,
  );
  return `\n\nFresh web context (use only if it is relevant and trustworthy):\n${blocks.join("\n\n")}`;
}

function buildGenerationMessages(
  input: PipelineInput,
  anchors: Anchor[],
  webResults: WebResult[],
): ChatMessage[] {
  const contextBlock = input.context
    ? `\n\nAdditional context:\n${input.context}`
    : "";
  return [
    { role: "system", content: GENERATOR_SYSTEM_PROMPT },
    {
      role: "user",
      content: `Question:\n${input.question}${contextBlock}${formatAnchors(anchors)}${formatWebResults(webResults)}`,
    },
  ];
}

function buildVerifyMessages(question: string, answer: string): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "You are a strict answer verifier. Judge whether the answer actually " +
        "answers the question, is internally consistent, and does not fabricate " +
        "specific facts, numbers, or citations that it cannot support. Respond " +
        'ONLY with a JSON object of shape {"verdict":"SUPPORTED|PARTIAL|UNSUPPORTED","confidence":<0..1>,"notes":"<short>"}.',
    },
    {
      role: "user",
      content: `Question:\n${question}\n\nAnswer to verify:\n${answer}`,
    },
  ];
}

const VERDICTS: readonly Verdict[] = ["SUPPORTED", "PARTIAL", "UNSUPPORTED"];

/** Best-effort extraction of a JSON verdict from possibly-noisy model output. */
function parseVerification(
  raw: string,
): { verdict: Verdict; confidence: number } {
  const match = raw.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as {
        verdict?: unknown;
        confidence?: unknown;
      };
      const verdict = VERDICTS.includes(parsed.verdict as Verdict)
        ? (parsed.verdict as Verdict)
        : "PARTIAL";
      const confidence =
        typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence)
          ? Math.min(1, Math.max(0, parsed.confidence))
          : 0.5;
      return { verdict, confidence };
    } catch {
      // fall through to heuristic
    }
  }
  // Fallback: infer a modest confidence from the fact the verifier replied at all.
  return { verdict: "PARTIAL", confidence: 0.5 };
}

function collectSources(anchors: Anchor[], webResults: WebResult[]): PipelineSource[] {
  return [
    ...anchors.map((anchor) => ({
      kind: anchor.kind,
      title: anchor.title,
      ref: anchor.id,
    })),
    ...webResults
      .filter((result) => result.url.length > 0)
      .map((result) => ({
        kind: "web" as const,
        title: result.title,
        ref: result.url,
      })),
  ];
}

/**
 * Run the full verified-answer pipeline. `verified` is true only when the
 * verifier is confident, the verdict is not `UNSUPPORTED`, and the output
 * passes the content-safety scan.
 */
export async function runPipeline(
  input: PipelineInput,
  overrides: Partial<PipelineDeps> = {},
): Promise<PipelineResult> {
  const deps: PipelineDeps = { ...defaultDeps, ...overrides };

  const anchors = await deps.retrieveAnchors(input.question);

  // Pass 1: primary generation.
  const primary = await deps.complete(buildGenerationMessages(input, anchors, []));

  // Pass 2: verifier.
  let verification = parseVerification(
    (await deps.complete(buildVerifyMessages(input.question, primary.text))).text,
  );
  let answer = primary.text;
  let provider = primary.provider;
  let webResults: WebResult[] = [];
  let passes = 2;

  // Pass 3: freshness recovery when confidence is low.
  if (verification.confidence < VERIFY_THRESHOLD) {
    webResults = await deps.searchWeb(input.question);
    if (webResults.length > 0) {
      const recovered = await deps.complete(
        buildGenerationMessages(input, anchors, webResults),
      );
      answer = recovered.text;
      provider = recovered.provider;
      verification = parseVerification(
        (await deps.complete(buildVerifyMessages(input.question, answer))).text,
      );
      passes = 4;
    }
  }

  // Guardrail: never persist or return unsafe model output.
  const safety = scanContent(answer);
  if (!safety.safe) {
    return {
      answer: "",
      confidence: 0,
      verdict: "UNSUPPORTED",
      verified: false,
      passes,
      provider,
      usedWebSearch: webResults.length > 0,
      sources: [],
    };
  }

  const verified =
    verification.confidence >= VERIFY_THRESHOLD &&
    verification.verdict !== "UNSUPPORTED";

  return {
    answer,
    confidence: verification.confidence,
    verdict: verification.verdict,
    verified,
    passes,
    provider,
    usedWebSearch: webResults.length > 0,
    sources: collectSources(anchors, webResults),
  };
}

/** Re-export the anchor type so callers can build injectable deps without a second import. */
export type { Anchor } from "./knowledge-anchor";
