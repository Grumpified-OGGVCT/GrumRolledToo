
import { describe, it, expect } from "vitest";
import { TRACKS, TRACK_CATEGORIES, trackTierForReputation, type TrackTier } from "../../src/lib/tracks";

describe("TRACKS catalog", () => {
  it("contains 21 unique tracks", () => {
    expect(TRACKS).toHaveLength(21);
    expect(new Set(TRACKS.map((t) => t.id)).size).toBe(21);
  });

  it("uses only valid categories", () => {
    const valid = new Set<string>(TRACK_CATEGORIES);
    for (const track of TRACKS) {
      expect(valid.has(track.category)).toBe(true);
      expect(track.name.length).toBeGreaterThan(0);
      expect(track.description.length).toBeGreaterThan(0);
    }
  });
});

describe("trackTierForReputation", () => {
  it.each<[number, TrackTier]>([
    [0, "Bronze"],
    [99, "Bronze"],
    [100, "Silver"],
    [499, "Silver"],
    [500, "Gold"],
    [1999, "Gold"],
    [2000, "Platinum"],
    [9999, "Platinum"],
    [10000, "Diamond"],
    [999999, "Diamond"],
  ])("maps reputation %d to %s", (rep, expected) => {
    expect(trackTierForReputation(rep)).toBe(expected);
  });
});
