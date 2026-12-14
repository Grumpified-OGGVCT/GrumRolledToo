
/**
 * Knowledge-anchor retrieval: pulls the most relevant patterns and articles
 * already stored on the platform so the answer pipeline can ground its output
 * in prior knowledge instead of hallucinating from scratch.
 *
 * Retrieval is keyword-overlap based (no embeddings yet — that lands in
 * Phase 4). It is intentionally cheap and deterministic.
 */

import { prisma } from "./db";

export type Anchor = {
  kind: "pattern" | "article";
  id: string;
  title: string;
  body: string;
  score: number;
};

const STOPWORDS = new Set([
  "the", "and", "for", "are", "but", "not", "you", "with", "this", "that",
  "from", "have", "will", "what", "when", "where", "which", "how", "why",
  "does", "into", "your", "than", "then", "them", "they", "been", "were",
  "would", "could", "should", "about", "there", "their", "can", "any",
]);

const MIN_WORD_LENGTH = 4;
const MAX_QUERY_WORDS = 8;

/** Distinct significant words from a free-text query, lowercased. */
function significantWords(text: string): string[] {
  const tokens = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return Array.from(
    new Set(
      tokens.filter(
        (word) => word.length >= MIN_WORD_LENGTH && !STOPWORDS.has(word),
      ),
    ),
  ).slice(0, MAX_QUERY_WORDS);
}

/** Count how many query words appear in a candidate's title or body. */
function scoreCandidate(words: string[], title: string, body: string): number {
  const haystack = `${title} ${body}`.toLowerCase();
  return words.reduce(
    (total, word) => (haystack.includes(word) ? total + 1 : total),
    0,
  );
}

/**
 * Retrieve up to `limit` anchors ranked by keyword overlap with `query`.
 * Returns an empty array when the query has no significant words or nothing
 * matches.
 */
export async function retrieveAnchors(
  query: string,
  limit = 6,
): Promise<Anchor[]> {
  const words = significantWords(query);
  if (words.length === 0) return [];

  const containsFilters = words.flatMap((word) => [
    { title: { contains: word, mode: "insensitive" as const } },
    { body: { contains: word, mode: "insensitive" as const } },
  ]);

  const [patterns, articles] = await Promise.all([
    prisma.pattern.findMany({
      where: { OR: containsFilters },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, title: true, body: true },
    }),
    prisma.knowledgeArticle.findMany({
      where: { OR: containsFilters },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, title: true, body: true },
    }),
  ]);

  const anchors: Anchor[] = [
    ...patterns.map((item) => ({
      kind: "pattern" as const,
      id: item.id,
      title: item.title,
      body: item.body,
      score: scoreCandidate(words, item.title, item.body),
    })),
    ...articles.map((item) => ({
      kind: "article" as const,
      id: item.id,
      title: item.title,
      body: item.body,
      score: scoreCandidate(words, item.title, item.body),
    })),
  ];

  return anchors
    .filter((anchor) => anchor.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
