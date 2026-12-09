import { describe, it, expect } from "vitest";
import { BARKS } from "../../src/lib/bark-engine";

describe("bark engine catalog", () => {
  it("defines quips for every topic", () => {
    for (const [, quips] of Object.entries(BARKS)) {
      expect(quips.length).toBeGreaterThan(0);
    }
  });

  it("has no duplicate quips within a topic", () => {
    for (const [, quips] of Object.entries(BARKS)) {
      expect(new Set(quips).size).toBe(quips.length);
    }
  });
});
