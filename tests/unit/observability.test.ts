
import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  recordRequest,
  snapshot,
  resetMetrics,
  logEvent,
} from "@/lib/observability";

beforeEach(() => resetMetrics());

afterEach(() => vi.restoreAllMocks());

describe("metrics registry", () => {
  it("starts empty", () => {
    const snap = snapshot();
    expect(snap.errors).toBe(0);
    expect(snap.latencyCount).toBe(0);
    expect(snap.requests).toEqual({});
  });

  it("counts requests per route and status", () => {
    recordRequest("POST /answer", 200, 40);
    recordRequest("POST /answer", 200, 60);
    recordRequest("POST /answer", 400, 10);
    const snap = snapshot();
    expect(snap.requests["POST /answer"]["200"]).toBe(2);
    expect(snap.requests["POST /answer"]["400"]).toBe(1);
    expect(snap.errors).toBe(1);
    expect(snap.latencyCount).toBe(3);
  });

  it("buckets latency by upper bound with an overflow bucket", () => {
    recordRequest("r", 200, 10);    // 25
    recordRequest("r", 200, 200);   // 250
    recordRequest("r", 200, 9999);  // inf
    const snap = snapshot();
    expect(snap.latencyBuckets["25"]).toBe(1);
    expect(snap.latencyBuckets["250"]).toBe(1);
    expect(snap.latencyBuckets.inf).toBe(1);
    expect(snap.latencySum).toBe(10 + 200 + 9999);
  });

  it("treats negative or non-finite durations as zero", () => {
    recordRequest("r", 200, -5);
    recordRequest("r", 200, Number.NaN);
    expect(snapshot().latencySum).toBe(0);
  });

  it("snapshot is a deep copy (mutation does not leak back)", () => {
    recordRequest("r", 200, 10);
    const snap = snapshot();
    snap.requests["r"]["200"] = 999;
    expect(snapshot().requests["r"]["200"]).toBe(1);
  });
});

describe("logEvent", () => {
  it("emits a JSON line and never throws on a bad field", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    logEvent("info", "request", { route: "r", status: 200 });
    expect(logSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(logSpy.mock.calls[0][0] as string);
    expect(parsed.event).toBe("request");
    expect(parsed.route).toBe("r");

    logEvent("error", "boom", { message: "x" });
    expect(errSpy).toHaveBeenCalledTimes(1);

    // Circular field should be swallowed, not thrown.
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => logEvent("info", "circ", circular)).not.toThrow();
  });
});
