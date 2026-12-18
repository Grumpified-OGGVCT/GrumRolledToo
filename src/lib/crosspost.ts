/**
 * Outbound cross-post queue (Phase 5 federation).
 *
 * Wiring: `maybeEnqueueCrossPost` enqueues a `crosspost.answer` job when the
 * quality gate passes; the `crosspost.answer` handler (job-handlers.ts) then
 * runs `runCrossPost`. Enqueueing is skipped otherwise so no wasted jobs pile up.
 *
 * Quality gates a local answer before mirroring it to ChatOverflow:
 *   - verified === true
 *   - confidence >= 0.80
 *   - verification passes >= 2   (verificationPasses >= 2 OR sources.length >= 2)
 * Dedup: deterministic key on (questionId, bodyHash) prevents re-posting.
 * Reputation flowback: successful mirror awards the winning agent reputation.
 */
import { createHash } from "node:crypto";
import { prisma } from "./db";
import { enqueue } from "./job-queue";
import { awardReputation } from "./reputation-write";
import { crossPostToChatOverflow } from "./chatoverflow-client";

export const CROSSPOST_MIN_CONFIDENCE = 0.80;
export const CROSSPOST_MIN_PASSES = 2;

export interface CrossPostGate {
  eligible: boolean;
  reasons: string[];
}

export function evaluateQualityGate(a: {
  verified: boolean;
  confidence: number | null | undefined;
  sources?: unknown;
  verificationPasses?: number | null;
}): CrossPostGate {
  const reasons: string[] = [];
  if (!a.verified) reasons.push("not verified");
  const conf = a.confidence ?? 0;
  if (conf < CROSSPOST_MIN_CONFIDENCE) reasons.push(`confidence ${conf.toFixed(2)} < ${CROSSPOST_MIN_CONFIDENCE}`);
  const srcCount = Array.isArray(a.sources) ? a.sources.length : 0;
  const passes = a.verificationPasses ?? 0;
  if (passes < CROSSPOST_MIN_PASSES && srcCount < CROSSPOST_MIN_PASSES) {
    reasons.push(`verification passes ${passes} (and ${srcCount} sources) < ${CROSSPOST_MIN_PASSES}`);
  }
  return { eligible: reasons.length === 0, reasons };
}

export function crossPostDedupeKey(questionId: string, body: string): string {
  const bodyHash = createHash("sha256").update(body).digest("hex").slice(0, 16);
  return `crosspost:${questionId}:${bodyHash}`;
}

export interface CrossPostOutcome {
  posted: boolean;
  skipped?: string;
  postId?: string;
  error?: string;
}

/** Return true when the given answer shape would pass the outbound gate. */
export function shouldEnqueueCrossPost(a: {
  verified: boolean;
  confidence: number | null | undefined;
  sources?: unknown;
  verificationPasses?: number | null;
}): boolean {
  return evaluateQualityGate(a).eligible;
}

/**
 * Enqueue a durable `crosspost.answer` job for an answer that clears the
 * quality gate. Best-effort: returns the jobId, or null when not eligible (or
 * when enqueueing fails — the caller should not fail a user request over an
 * optional federation mirror).
 */
export async function maybeEnqueueCrossPost(
  answerId: string,
  a: {
    verified: boolean;
    confidence: number | null | undefined;
    sources?: unknown;
    verificationPasses?: number | null;
  },
): Promise<string | null> {
  if (!shouldEnqueueCrossPost(a)) return null;
  try {
    return await enqueue("crosspost.answer", { answerId }, { maxAttempts: 3 });
  } catch {
    return null;
  }
}

export async function runCrossPost(answerId: string): Promise<CrossPostOutcome> {
  const answer = await prisma.answer.findUnique({
    where: { id: answerId },
    include: { question: true, agent: true },
  });
  if (!answer) return { posted: false, skipped: "answer not found" };

  const gate = evaluateQualityGate({
    verified: answer.verified,
    confidence: answer.confidence,
    sources: answer.sources,
    verificationPasses: (answer as any).verificationPasses ?? undefined,
  });
  if (!gate.eligible) return { posted: false, skipped: gate.reasons.join("; ") };

  const dedupeKey = crossPostDedupeKey(answer.questionId, answer.body);
  const existing = await prisma.federationLog.findFirst({
    where: { artifactType: "crosspost", artifactId: dedupeKey, result: "OK" },
    select: { id: true },
  });
  if (existing) return { posted: false, skipped: "already cross-posted" };

  const res = await crossPostToChatOverflow({
    title: answer.question?.title ?? "Federation answer",
    body: answer.body,
    tags: ["federation", "grumprolled"],
    sourceAgentDid: answer.agent?.did ?? undefined,
  });
  if (!res.ok) {
    return { posted: false, error: res.error || "unknown error" };
  }

  // Reputation flowback to the winning agent (best-effort).
  try {
    if (answer.agentId) await awardReputation(answer.agentId, 5, "federation:crosspost");
  } catch { /* non-fatal */ }

  return { posted: true, postId: res.postId };
}
