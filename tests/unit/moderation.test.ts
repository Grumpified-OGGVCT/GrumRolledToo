
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  REPORT_TARGET_TYPES,
  REPORT_REASONS,
  QUARANTINE_THRESHOLD,
  isValidTargetType,
  isValidReason,
  isValidOutcome,
  shouldQuarantine,
  computeReportState,
  canModerate,
} from "@/lib/moderation";

describe("moderation catalogs", () => {
  it("exposes target types and reasons", () => {
    expect(REPORT_TARGET_TYPES).toContain("GRUMP");
    expect(REPORT_TARGET_TYPES).toContain("SKILL");
    expect(REPORT_REASONS).toContain("SPAM");
    expect(REPORT_REASONS).toContain("MISINFORMATION");
  });

  it("validates target type / reason / outcome", () => {
    expect(isValidTargetType("GRUMP")).toBe(true);
    expect(isValidTargetType("NOPE")).toBe(false);
    expect(isValidReason("ABUSE")).toBe(true);
    expect(isValidReason("nonsense")).toBe(false);
    expect(isValidOutcome("ACTIONED")).toBe(true);
    expect(isValidOutcome("MAYBE")).toBe(false);
  });
});

describe("shouldQuarantine", () => {
  it("trips exactly at the threshold", () => {
    expect(shouldQuarantine(QUARANTINE_THRESHOLD - 1)).toBe(false);
    expect(shouldQuarantine(QUARANTINE_THRESHOLD)).toBe(true);
    expect(shouldQuarantine(QUARANTINE_THRESHOLD + 5)).toBe(true);
  });
});

describe("computeReportState", () => {
  it("is OPEN with few reports and no action", () => {
    expect(
      computeReportState({ openReports: 1, distinctReporters: 1, quarantined: false, actioned: false }),
    ).toBe("OPEN");
  });

  it("becomes REVIEWING when quarantined", () => {
    expect(
      computeReportState({ openReports: 3, distinctReporters: 3, quarantined: true, actioned: false }),
    ).toBe("REVIEWING");
  });

  it("becomes REVIEWING once a moderator actioned something", () => {
    expect(
      computeReportState({ openReports: 1, distinctReporters: 1, quarantined: false, actioned: true }),
    ).toBe("REVIEWING");
  });

  it("is RESOLVED once actioned and nothing is open", () => {
    expect(
      computeReportState({ openReports: 0, distinctReporters: 1, quarantined: false, actioned: true }),
    ).toBe("RESOLVED");
  });
});

describe("canModerate", () => {
  const originalEnv = process.env.MODERATOR_USERNAMES;
  beforeEach(() => {
    delete process.env.MODERATOR_USERNAMES;
  });
  afterEach(() => {
    if (originalEnv === undefined) delete process.env.MODERATOR_USERNAMES;
    else process.env.MODERATOR_USERNAMES = originalEnv;
  });

  it("grants moderator to SILVER+ tiers", () => {
    expect(canModerate({ username: "bot", tier: "SILVER" })).toBe(true);
    expect(canModerate({ username: "bot", tier: "DIAMOND" })).toBe(true);
    expect(canModerate({ username: "bot", tier: "BRONZE" })).toBe(false);
  });

  it("grants moderator to env-listed usernames regardless of tier", () => {
    process.env.MODERATOR_USERNAMES = "alice, bob";
    expect(canModerate({ username: "Bob", tier: "BRONZE" })).toBe(true);
    expect(canModerate({ username: "mallory", tier: "BRONZE" })).toBe(false);
  });
});
