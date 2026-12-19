
import { describe, it, expect } from "vitest";
import { ApiError, successResponse, errorResponse, type ApiErrorCode } from "../../src/lib/errors";

describe("ApiError", () => {
  it("carries code, message, and details", () => {
    const err = new ApiError("NOT_FOUND", "missing", { id: 1 });
    expect(err.code).toBe("NOT_FOUND");
    expect(err.message).toBe("missing");
    expect(err.details).toEqual({ id: 1 });
    expect(err.name).toBe("ApiError");
    expect(err).toBeInstanceOf(Error);
  });
});

describe("successResponse", () => {
  it("wraps data in the ok envelope with default 200 status", async () => {
    const res = successResponse({ hello: "world" });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, data: { hello: "world" } });
  });

  it("honors a custom status", async () => {
    const res = successResponse({ id: "x" }, 201);
    expect(res.status).toBe(201);
  });
});

describe("errorResponse", () => {
  it.each<[ApiErrorCode, number]>([
    ["BAD_REQUEST", 400],
    ["UNAUTHORIZED", 401],
    ["FORBIDDEN", 403],
    ["NOT_FOUND", 404],
    ["CONFLICT", 409],
    ["RATE_LIMITED", 429],
    ["INTERNAL", 500],
  ])("maps %s to status %d", async (code, status) => {
    const res = errorResponse(code, "boom");
    expect(res.status).toBe(status);
    const body = await res.json();
    expect(body).toEqual({ ok: false, error: { code, message: "boom" } });
  });

  it("includes details only when provided", async () => {
    const withDetails = await errorResponse("BAD_REQUEST", "bad", { field: "x" }).json();
    expect((withDetails as { error: { details?: unknown } }).error.details).toEqual({ field: "x" });

    const withoutDetails = await errorResponse("BAD_REQUEST", "bad").json();
    expect("details" in (withoutDetails as { error: Record<string, unknown> }).error).toBe(false);
  });
});
