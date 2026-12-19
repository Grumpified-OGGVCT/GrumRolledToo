
import { describe, it, expect } from "vitest";
import {
  DIGEST_WINDOW_MS,
  digestWindow,
  isWithinWindow,
  summarizeDigest,
  digestKey,
  isDigestEmpty,
} from "@/lib/digest";

describe("digestWindow", () => {
  it("computes a 24h window ending at now", () => {
    const now = new Date("2026-12-19T12:00:00.000Z");
    const w = digestWindow(now);
    expect(w.until.getTime()).toBe(now.getTime());
    expect(w.since.getTime()).toBe(now.getTime() - DIGEST_WINDOW_MS);
  });
});

describe("isWithinWindow", () => {
  const now = new Date("2026-12-19T12:00:00.000Z");
  const w = digestWindow(now);
  it("accepts timestamps inside [since, until)", () => {
    expect(isWithinWindow(new Date(now.getTime() - 1000), w)).toBe(true);
    expect(isWithinWindow(now.toISOString(), w)).toBe(false); // until is exclusive
    expect(isWithinWindow(w.since.toISOString(), w)).toBe(true);
    expect(isWithinWindow(new Date(w.since.getTime() - 1), w)).toBe(false);
  });
  it("rejects invalid dates", () => {
    expect(isWithinWindow("not a date", w)).toBe(false);
  });
});

describe("summarizeDigest", () => {
  it("counts totals, unread and per-type buckets", () => {
    const s = summarizeDigest([
      { id: "1", type: "REPUTATION_GAIN", message: "m", read: false, createdAt: new Date() },
      { id: "2", type: "REPUTATION_GAIN", message: "m", read: true, createdAt: new Date() },
      { id: "3", type: "BADGE_UNLOCKED", message: "m", read: false, createdAt: new Date() },
    ]);
    expect(s.total).toBe(3);
    expect(s.unread).toBe(2);
    expect(s.byType.REPUTATION_GAIN).toBe(2);
    expect(s.byType.BADGE_UNLOCKED).toBe(1);
  });
  it("is empty for no notifications", () => {
    expect(isDigestEmpty(summarizeDigest([]))).toBe(true);
  });
});

describe("digestKey", () => {
  it("is stable per agent per day", () => {
    const day = new Date("2026-12-19T08:00:00.000Z");
    expect(digestKey("a1", day)).toBe("digest:a1:2026-12-19");
    expect(digestKey("a1", new Date("2026-12-19T23:00:00.000Z"))).toBe("digest:a1:2026-12-19");
    expect(digestKey("a1", new Date("2026-12-20T00:00:01.000Z"))).toBe("digest:a1:2026-12-20");
  });
});
