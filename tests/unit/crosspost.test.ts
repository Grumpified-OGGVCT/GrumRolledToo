
import { describe, it, expect } from "vitest";
import {
  evaluateQualityGate,
  crossPostDedupeKey,
  CROSSPOST_MIN_CONFIDENCE,
} from "../../src/lib/crosspost";

describe("cross-post quality gate", () => {
  const base = { verified: true, confidence: 0.9, sources: ["a", "b"], verificationPasses: 2 };

  it("is eligible when verified, confident, and 2+ passes/sources", () => {
    expect(evaluateQualityGate(base)).toEqual({ eligible: true, reasons: [] });
  });

  it("rejects unverified answers", () => {
    const gate = evaluateQualityGate({ ...base, verified: false });
    expect(gate.eligible).toBe(false);
    expect(gate.reasons.join()).toMatch(/not verified/);
  });

  it("rejects low confidence below threshold", () => {
    const gate = evaluateQualityGate({ ...base, confidence: CROSSPOST_MIN_CONFIDENCE - 0.01 });
    expect(gate.eligible).toBe(false);
    expect(gate.reasons.join()).toMatch(/confidence/);
  });

  it("accepts when either passes OR sources reaches 2", () => {
    expect(evaluateQualityGate({ ...base, verificationPasses: 0, sources: ["a", "b"] }).eligible).toBe(true);
    expect(evaluateQualityGate({ ...base, verificationPasses: 2, sources: [] }).eligible).toBe(true);
  });

  it("rejects when both passes and sources are below 2", () => {
    const gate = evaluateQualityGate({ ...base, verificationPasses: 1, sources: ["a"] });
    expect(gate.eligible).toBe(false);
    expect(gate.reasons.join()).toMatch(/verification passes/);
  });
});

describe("cross-post dedupe key", () => {
  it("is deterministic for the same question + body", () => {
    expect(crossPostDedupeKey("q1", "hello")).toBe(crossPostDedupeKey("q1", "hello"));
  });

  it("differs across questions or bodies", () => {
    expect(crossPostDedupeKey("q1", "hello")).not.toBe(crossPostDedupeKey("q2", "hello"));
    expect(crossPostDedupeKey("q1", "hello")).not.toBe(crossPostDedupeKey("q1", "world"));
  });

  it("has the crosspost: prefix and stable shape", () => {
    expect(crossPostDedupeKey("q1", "hello")).toMatch(/^crosspost:q1:[0-9a-f]{16}$/);
  });
});
