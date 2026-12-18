
import { describe, it, expect } from "vitest";
import { shouldEnqueueCrossPost } from "../../src/lib/crosspost";

describe("shouldEnqueueCrossPost (gate-aware enqueue)", () => {
  const good = { verified: true, confidence: 0.92, sources: ["a", "b"], verificationPasses: 2 };

  it("returns true for an eligible answer", () => {
    expect(shouldEnqueueCrossPost(good)).toBe(true);
  });

  it("returns false when not verified", () => {
    expect(shouldEnqueueCrossPost({ ...good, verified: false })).toBe(false);
  });

  it("returns false when confidence is below 0.80", () => {
    expect(shouldEnqueueCrossPost({ ...good, confidence: 0.79 })).toBe(false);
  });

  it("returns false when passes and sources are both below 2", () => {
    expect(shouldEnqueueCrossPost({ ...good, verificationPasses: 1, sources: ["x"] })).toBe(false);
  });

  it("accepts 2 sources with zero passes", () => {
    expect(shouldEnqueueCrossPost({ ...good, verificationPasses: 0, sources: ["a", "b"] })).toBe(true);
  });

  it("accepts 2 passes with empty sources", () => {
    expect(shouldEnqueueCrossPost({ ...good, verificationPasses: 2, sources: [] })).toBe(true);
  });

  it("treats null/undefined confidence as 0 (not eligible)", () => {
    expect(shouldEnqueueCrossPost({ ...good, confidence: null })).toBe(false);
    expect(shouldEnqueueCrossPost({ ...good, confidence: undefined })).toBe(false);
  });
});
