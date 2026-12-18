
import { describe, it, expect } from "vitest";
import {
  parseLimit,
  encodeCursor,
  decodeCursor,
  pageFromExtra,
  paginate,
  DEFAULT_LIMIT,
  MAX_LIMIT,
} from "@/lib/pagination";

describe("parseLimit", () => {
  it("parses a valid integer", () => {
    expect(parseLimit("15")).toBe(15);
  });
  it("falls back to the default for missing/invalid values", () => {
    expect(parseLimit(null)).toBe(DEFAULT_LIMIT);
    expect(parseLimit("abc")).toBe(DEFAULT_LIMIT);
    expect(parseLimit("0")).toBe(DEFAULT_LIMIT);
    expect(parseLimit("-3")).toBe(DEFAULT_LIMIT);
  });
  it("clamps at the max", () => {
    expect(parseLimit("10000")).toBe(MAX_LIMIT);
  });
});

describe("cursor encode/decode", () => {
  it("round-trips a position", () => {
    const c = encodeCursor("42", "row_1");
    expect(decodeCursor(c)).toEqual({ k: "42", id: "row_1" });
  });
  it("returns null for malformed cursors", () => {
    expect(decodeCursor(null)).toBeNull();
    expect(decodeCursor("not-base64-json")).toBeNull();
    expect(decodeCursor(Buffer.from("{}").toString("base64url"))).toBeNull();
  });
});

describe("pageFromExtra", () => {
  const pos = (r: { rep: number; id: string }) => ({ k: String(r.rep), id: r.id });

  it("returns a full page with no cursor when no extra row exists", () => {
    const rows = [
      { id: "a", rep: 3 },
      { id: "b", rep: 2 },
    ];
    const page = pageFromExtra(rows, 5, pos);
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBeNull();
  });

  it("trims the sentinel row and emits a next cursor", () => {
    const rows = [
      { id: "a", rep: 3 },
      { id: "b", rep: 2 },
      { id: "c", rep: 1 }, // sentinel
    ];
    const page = pageFromExtra(rows, 2, pos);
    expect(page.items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeCursor(page.nextCursor)).toEqual({ k: "2", id: "b" });
  });
});

describe("paginate (in-memory)", () => {
  const list = [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }];

  it("returns the first page and a cursor", () => {
    const page = paginate(list, { limit: 2 });
    expect(page.items.map((i) => i.id)).toEqual(["1", "2"]);
    expect(page.nextCursor).not.toBeNull();
  });

  it("continues after the cursor", () => {
    const page = paginate(list, { limit: 2, cursor: encodeCursor("", "2") });
    expect(page.items.map((i) => i.id)).toEqual(["3", "4"]);
    expect(page.nextCursor).toBeNull();
  });

  it("restarts from the beginning on an unknown cursor", () => {
    const page = paginate(list, { limit: 2, cursor: encodeCursor("", "zzz") });
    expect(page.items.map((i) => i.id)).toEqual(["1", "2"]);
  });
});
