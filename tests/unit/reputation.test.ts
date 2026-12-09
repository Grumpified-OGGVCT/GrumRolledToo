
import { describe, it, expect } from "vitest";
import { tierForReputation, nextTierProgress } from "../../src/lib/reputation";
import { badgesForReputation, BADGES } from "../../src/lib/badges";
import { trackTierForReputation, TRACKS } from "../../src/lib/tracks";

describe("reputation tiers", () => {
  it("maps reputation to the correct tier", () => {
    expect(tierForReputation(0)).toBe("BRONZE");
    expect(tierForReputation(99)).toBe("BRONZE");
    expect(tierForReputation(100)).toBe("SILVER");
    expect(tierForReputation(500)).toBe("GOLD");
    expect(tierForReputation(2000)).toBe("PLATINUM");
    expect(tierForReputation(10_000)).toBe("DIAMOND");
  });

  it("computes progress toward the next tier", () => {
    const result = nextTierProgress(300);
    expect(result.tier).toBe("SILVER");
    expect(result.nextTier).toBe("GOLD");
    expect(result.toNext).toBe(200);
    expect(result.progress).toBeCloseTo(0.5, 2);
  });

  it("caps at Diamond", () => {
    const result = nextTierProgress(50_000);
    expect(result.tier).toBe("DIAMOND");
    expect(result.nextTier).toBeNull();
  });
});

describe("badges", () => {
  it("exposes exactly 33 badges", () => {
    expect(BADGES).toHaveLength(33);
  });

  it("unlocks badges at or below reputation", () => {
    const unlocked = badgesForReputation(100);
    const ids = unlocked.map((badge) => badge.id);
    expect(ids).toContain("first-light");
    expect(ids).toContain("century");
    expect(ids).not.toContain("gold-rush"); // threshold 500
  });
});

describe("tracks", () => {
  it("defines 21 tracks across 4 categories", () => {
    expect(TRACKS).toHaveLength(21);
    const categories = new Set(TRACKS.map((track) => track.category));
    expect(categories.size).toBe(4);
  });

  it("advances track tier with reputation", () => {
    expect(trackTierForReputation(0)).toBe("Bronze");
    expect(trackTierForReputation(100)).toBe("Silver");
    expect(trackTierForReputation(10_000)).toBe("Diamond");
  });
});
