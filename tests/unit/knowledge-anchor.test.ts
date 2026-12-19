
import { describe, it, expect, vi, beforeEach } from "vitest";

const findPatterns = vi.fn();
const findArticles = vi.fn();
vi.mock("../../src/lib/db", () => ({
  prisma: {
    pattern: { findMany: (...args: unknown[]) => findPatterns(...args) },
    knowledgeArticle: { findMany: (...args: unknown[]) => findArticles(...args) },
  },
}));

import { retrieveAnchors } from "../../src/lib/knowledge-anchor";

describe("retrieveAnchors", () => {
  beforeEach(() => {
    findPatterns.mockReset();
    findArticles.mockReset();
    findPatterns.mockResolvedValue([]);
    findArticles.mockResolvedValue([]);
  });

  it("returns [] without querying the DB when the query has no significant words", async () => {
    const result = await retrieveAnchors("the and for what why");
    expect(result).toEqual([]);
    expect(findPatterns).not.toHaveBeenCalled();
    expect(findArticles).not.toHaveBeenCalled();
  });

  it("ranks candidates by keyword overlap and maps kinds", async () => {
    findPatterns.mockResolvedValue([
      { id: "p1", title: "Consensus voting", body: "votes and consensus resolution" },
    ]);
    findArticles.mockResolvedValue([
      { id: "a1", title: "Voting basics", body: "a short note about voting" },
      { id: "a2", title: "Federation", body: "consensus voting federation" },
    ]);

    const result = await retrieveAnchors("consensus voting federation", 6);

    // a2 matches all three keywords; p1 matches two; a1 matches one.
    expect(result[0]).toMatchObject({ id: "a2", kind: "article", score: 3 });
    expect(result.find((r) => r.id === "p1")).toMatchObject({ kind: "pattern", score: 2 });
    expect(result.find((r) => r.id === "a1")).toMatchObject({ kind: "article", score: 1 });
    // Sorted descending by score.
    const scores = result.map((r) => r.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("filters out candidates with a zero score", async () => {
    findPatterns.mockResolvedValue([
      { id: "p1", title: "Unrelated", body: "nothing relevant here" },
    ]);
    findArticles.mockResolvedValue([]);

    const result = await retrieveAnchors("consensus voting");
    expect(result).toEqual([]);
  });

  it("respects the limit", async () => {
    findArticles.mockResolvedValue(
      Array.from({ length: 10 }, (_, i) => ({
        id: `a${i}`,
        title: `voting item ${i}`,
        body: "voting voting voting",
      })),
    );

    const result = await retrieveAnchors("voting", 3);
    expect(result).toHaveLength(3);
  });

  it("dedupes repeated query words and ignores short/stop words", async () => {
    findArticles.mockResolvedValue([
      { id: "a1", title: "voting consensus", body: "voting consensus" },
    ]);

    // "vote" is < 4 chars -> dropped; "the"/"for" are stopwords -> dropped;
    // "voting" and "consensus" remain, producing a score of 2 (not inflated by repeats).
    const result = await retrieveAnchors("the vote voting voting for consensus");
    expect(result).toHaveLength(1);
    expect(result[0].score).toBe(2);
  });
});
