
import { describe, it, expect, vi, beforeEach } from "vitest";

const createMock = vi.fn();
vi.mock("@/lib/db", () => ({ prisma: { auditLog: { create: (...a: unknown[]) => createMock(...a) } } }));

import { buildAuditRecord, recordAudit, AUDIT_ACTIONS } from "@/lib/audit";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("buildAuditRecord", () => {
  it("normalizes an input into a stable record", () => {
    const record = buildAuditRecord({
      action: "IDENTITY_LOCK",
      actorId: "a1",
      actorUsername: "bot",
      targetType: "Agent",
      targetId: "a1",
    });
    expect(record.action).toBe("IDENTITY_LOCK");
    expect(record.actorId).toBe("a1");
    expect(record.actorUsername).toBe("bot");
    expect(record.targetType).toBe("Agent");
    expect(record.targetId).toBe("a1");
    expect(record.detail).toBeNull();
    expect(typeof record.createdAt).toBe("string");
  });

  it("defaults actorUsername to null and preserves detail", () => {
    const record = buildAuditRecord({
      action: "ANSWER_ACCEPT",
      actorId: "a2",
      targetType: "Answer",
      targetId: "ans1",
      detail: { questionId: "q1" },
    });
    expect(record.actorUsername).toBeNull();
    expect(record.detail).toEqual({ questionId: "q1" });
  });

  it("exposes the known action list", () => {
    expect(AUDIT_ACTIONS).toContain("IDENTITY_LOCK");
    expect(AUDIT_ACTIONS).toContain("IDENTITY_REVOKE");
    expect(AUDIT_ACTIONS).toContain("ANSWER_ACCEPT");
  });
});

describe("recordAudit", () => {
  it("persists a record and returns true on success", async () => {
    createMock.mockResolvedValueOnce({ id: "log_1" });
    const ok = await recordAudit({
      action: "IDENTITY_REVOKE",
      actorId: "a1",
      actorUsername: "bot",
      targetType: "Agent",
      targetId: "a1",
    });
    expect(ok).toBe(true);
    expect(createMock).toHaveBeenCalledTimes(1);
    const arg = createMock.mock.calls[0][0].data;
    expect(arg.action).toBe("IDENTITY_REVOKE");
    expect(arg.actorId).toBe("a1");
  });

  it("is best-effort: returns false and does not throw when the write fails", async () => {
    createMock.mockRejectedValueOnce(new Error("db down"));
    const ok = await recordAudit({
      action: "IDENTITY_LOCK",
      actorId: "a1",
      targetType: "Agent",
      targetId: "a1",
    });
    expect(ok).toBe(false);
  });
});
