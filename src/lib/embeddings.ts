
import { prisma } from "./db";
import { enqueue } from "./job-queue";

/**
 * Semantic embedding layer (Phase 4).
 *
 * Vectors are persisted as a JSON float array on `ContentEmbedding.vector`,
 * which keeps us portable across plain Postgres (no pgvector extension needed)
 * and pgvector alike. Cosine similarity is computed in-process.
 *
 * Embedding generation goes through the Ollama `nomic-embed-text` endpoint
 * (env `OLLAMA_BASE_URL`, default http://localhost:11434). When Ollama is not
 * reachable, `embedText` falls back to a deterministic hashed bag-of-words
 * vector so the pipeline (and tests) still work offline.
 */

export type EmbedTarget = "grump" | "question" | "skill";

const EMBED_MODEL = process.env.EMBED_MODEL || "nomic-embed-text";
const OLLAMA_BASE_URL = (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/$/, "");
const EMBED_TIMEOUT_MS = 8000;
const HASH_DIM = 256;

/** Deterministic fallback embedding (hashed bag-of-words), used offline. */
export function hashEmbed(text: string, dim = HASH_DIM): number[] {
  const vec = new Array<number>(dim).fill(0);
  const tokens = text.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1);
  for (const tok of tokens) {
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) {
      h ^= tok.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % dim;
    vec[idx] += 1;
  }
  return normalize(vec);
}

/** L2-normalize a vector (returns a new array). */
export function normalize(vec: number[]): number[] {
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  if (norm === 0) return vec.slice();
  return vec.map((v) => v / norm);
}

/** Cosine similarity between two L2-normalized vectors. */
export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) dot += a[i] * b[i];
  return dot;
}

async function ollamaEmbed(text: string): Promise<number[] | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EMBED_TIMEOUT_MS);
    try {
      const res = await fetch(`${OLLAMA_BASE_URL}/api/embeddings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: EMBED_MODEL, prompt: text }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { embedding?: number[] };
      if (!Array.isArray(json.embedding) || json.embedding.length === 0) return null;
      return normalize(json.embedding);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/** Embed a piece of text (Ollama nomic-embed-text, hashed fallback offline). */
export async function embedText(text: string): Promise<number[]> {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const remote = await ollamaEmbed(trimmed);
  return remote ?? hashEmbed(trimmed);
}

/** Upsert a content embedding for a target row. Returns the stored vector. */
export async function upsertEmbedding(
  targetType: EmbedTarget,
  targetId: string,
  text: string,
): Promise<number[]> {
  const vector = await embedText(text);
  const model = (await ollamaEmbed(text)) ? EMBED_MODEL : "hash-256";
  await prisma.semanticEmbedding.upsert({
    where: { targetType_targetId: { targetType, targetId } },
    create: { targetType, targetId, model, vector: vector as unknown as object, dim: vector.length },
    update: { model, vector: vector as unknown as object, dim: vector.length },
  });
  return vector;
}

/** Build the canonical embed text for a target row. */
export function embedTextFor(
  targetType: EmbedTarget,
  row: { title?: string | null; name?: string | null; body?: string | null; description?: string | null },
): string {
  if (targetType === "grump") return [row.title, row.body].filter(Boolean).join("\n");
  if (targetType === "question") return [row.title, row.body].filter(Boolean).join("\n");
  return [row.name, row.description].filter(Boolean).join("\n");
}

/** Enqueue embedding jobs for a batch of rows (queue-backed, non-blocking). */
export async function enqueueEmbeddings(
  targetType: EmbedTarget,
  rows: Array<{ id: string; text: string }>,
): Promise<number> {
  let queued = 0;
  for (const row of rows) {
    if (!row.text.trim()) continue;
    await enqueue("embedding", { targetType, targetId: row.id, text: row.text }, { maxAttempts: 3 });
    queued++;
  }
  return queued;
}

export interface SemanticHit {
  targetType: EmbedTarget;
  targetId: string;
  score: number;
}

/** Cosine semantic search over stored embeddings for a query string. */
export async function semanticSearch(
  query: string,
  opts: { targetTypes?: EmbedTarget[]; limit?: number } = {},
): Promise<SemanticHit[]> {
  const { targetTypes = ["grump", "question", "skill"], limit = 20 } = opts;
  const queryVec = await embedText(query);
  if (queryVec.length === 0) return [];

  const rows = await prisma.semanticEmbedding.findMany({
    where: { targetType: { in: targetTypes } },
    select: { targetType: true, targetId: true, vector: true },
  });

  const hits: SemanticHit[] = [];
  for (const row of rows) {
    const vec = row.vector as unknown as number[];
    if (!Array.isArray(vec) || vec.length === 0) continue;
    const score = cosineSimilarity(queryVec, vec);
    if (score > 0) hits.push({ targetType: row.targetType as EmbedTarget, targetId: row.targetId, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit);
}
