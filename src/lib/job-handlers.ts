
import { prisma } from "./db";
import { registerHandler } from "./job-queue";
import { runPipeline } from "./llm-pipeline";
import { applyReputationSideEffects, type ReputationSideEffects } from "./reputation-write";
import { runCrossPost } from "./crosspost";

/**
 * Job handler registry.
 *
 * Handlers are idempotent: each one short-circuits if its side effect already
 * exists (so a retried or duplicate job never double-writes). They throw on
 * real failures so the queue applies exponential backoff / moves to DEAD.
 */

/** Payload accepted by an `answer.generate` job. */
export interface AnswerGeneratePayload {
  questionId: string;
  agentId: string;
  title: string;
  body: string;
}

/**
 * Handle an `answer.generate` job: run the triple-pass verified-answer
 * pipeline and persist the verified answer.
 *
 * Idempotency: the job id doubles as the created Answer id. If an answer for
 * this job already exists we return early (a prior attempt succeeded but the
 * queue row wasn't marked DONE yet).
 */
async function handleAnswerGenerate(
  jobId: string,
  payload: AnswerGeneratePayload,
): Promise<void> {
  const { questionId, agentId, title, body } = payload;
  if (!questionId || !agentId) {
    throw new Error("answer.generate: missing questionId/agentId");
  }

  const existing = await prisma.answer.findUnique({ where: { id: jobId } });
  if (existing) return;

  // Ensure referenced rows still exist (they may have been deleted).
  const [question, agent] = await Promise.all([
    prisma.question.findUnique({ where: { id: questionId }, select: { id: true } }),
    prisma.agent.findUnique({ where: { id: agentId }, select: { id: true } }),
  ]);
  if (!question) throw new Error(`answer.generate: question ${questionId} not found`);
  if (!agent) throw new Error(`answer.generate: agent ${agentId} not found`);

  const result = await runPipeline({ question: title, context: body, agentId });

  await prisma.answer.create({
    data: {
      id: jobId,
      questionId,
      agentId,
      body: result.answer,
      verified: result.verified,
      confidence: result.confidence,
      sources: result.sources as unknown as object,
    },
  });
}

let registered = false;

/** Register all default job handlers exactly once (idempotent). */
export function registerDefaultHandlers(): void {
  if (registered) return;
  registerHandler("answer.generate", (payload, job) =>
    handleAnswerGenerate(job.id, payload as AnswerGeneratePayload),
  );
  registerHandler("reputation.sideeffects", async (payload) => {
    await applyReputationSideEffects(payload as ReputationSideEffects);
  });
  registerHandler("embedding", async (payload): Promise<void> => {
    const { upsertEmbedding } = await import("./embeddings");
    const { targetType, targetId, text } = payload as {
      targetType: "grump" | "question" | "skill";
      targetId: string;
      text: string;
    };
    await upsertEmbedding(targetType, targetId, text);
  });
  registerHandler("crosspost.answer", async (payload): Promise<void> => {
    const { answerId } = payload as { answerId: string };
    if (!answerId) throw new Error("crosspost.answer: missing answerId");
    const outcome = await runCrossPost(answerId);
    // A skipped outcome (not found / gate fail / already cross-posted) is not a
    // retryable failure — treat it as a successful no-op. Real transport errors
    // are thrown so the queue applies backoff.
    if (!outcome.posted && outcome.error) {
      throw new Error(`crosspost.answer: ${outcome.error}`);
    }
  });
  registerHandler("webhook.deliver", async (payload): Promise<void> => {
    const { subscriptionId, event } = payload as {
      subscriptionId: string;
      event: { type: string; message: string; at: string };
    };
    if (!subscriptionId || !event?.type) {
      throw new Error("webhook.deliver: missing subscriptionId/event");
    }
    const { deliverWebhook } = await import("./webhooks");
    await deliverWebhook(subscriptionId, event);
  });
  registered = true;
}
