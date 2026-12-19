
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const findMany = vi.fn();
const create = vi.fn();
vi.mock("../../src/lib/db", () => ({
  prisma: {
    barkUsageLog: {
      findMany: (...args: unknown[]) => findMany(...args),
      create: (...args: unknown[]) => create(...args),
    },
  },
}));

import { BARKS, pickBark, type BarkTopic } from "../../src/lib/bark-engine";

describe("BARKS catalog", () => {
  it("provides at least one quip for every topic", () => {
    const topics: BarkTopic[] = [
      "WELCOME",
      "GRUMP_POSTED",
      "UPVOTE",
      "DOWNVOTE",
      "ANSWER_ACCEPTED",
      "BADGE_UNLOCKED",
      "TIER_PROMOTED",
      "ERROR",
    ];
    for (const topic of topics) {
      expect(BARKS[topic].length).toBeGreaterThan(0);
    }
  });
});

describe("pickBark", () => {
  beforeEach(() => {
    findMany.mockReset();
    create.mockReset();
    create.mockResolvedValue({ id: "log-1" });
    vi.spyOn(Math, "random").mockReturnValue(0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns a quip from the topic catalog and logs it", async () => {
    findMany.mockResolvedValue([]);
    const chosen = await pickBark("agent-1", "UPVOTE");
    expect(BARKS.UPVOTE).toContain(chosen);
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ agentId: "agent-1", topic: "UPVOTE", bark: chosen }),
    });
  });

  it("avoids quips already used in the last 24h", async () => {
    const [first, second, third] = BARKS.UPVOTE;
    findMany.mockResolvedValue([{ bark: first }, { bark: second }]);
    const chosen = await pickBark("agent-1", "UPVOTE");
    expect(chosen).toBe(third);
  });

  it("falls back to the full catalog when every quip was recently used", async () => {
    findMany.mockResolvedValue(BARKS.ERROR.map((bark) => ({ bark })));
    const chosen = await pickBark("agent-1", "ERROR");
    expect(BARKS.ERROR).toContain(chosen);
  });

  it("still returns a quip when the usage log throws (best-effort logging)", async () => {
    findMany.mockRejectedValue(new Error("db down"));
    create.mockRejectedValue(new Error("db down"));
    const chosen = await pickBark("agent-1", "WELCOME");
    expect(BARKS.WELCOME).toContain(chosen);
  });
});
