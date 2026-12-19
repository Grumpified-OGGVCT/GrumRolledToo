
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { isWebSearchConfigured, searchWeb } from "../../src/lib/web-search";

const ORIGINAL_ENV = { ...process.env };

describe("isWebSearchConfigured", () => {
  beforeEach(() => {
    delete process.env.WEB_SEARCH_URL;
  });
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("is false when WEB_SEARCH_URL is unset", () => {
    expect(isWebSearchConfigured()).toBe(false);
  });

  it("is true when WEB_SEARCH_URL is set", () => {
    process.env.WEB_SEARCH_URL = "https://search.example/api";
    expect(isWebSearchConfigured()).toBe(true);
  });
});

describe("searchWeb", () => {
  beforeEach(() => {
    delete process.env.WEB_SEARCH_URL;
    delete process.env.WEB_SEARCH_API_KEY;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  it("returns [] and does not fetch when unconfigured", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(searchWeb("anything")).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps results, prefers snippet over content, and slices to 5", async () => {
    process.env.WEB_SEARCH_URL = "https://search.example/api";
    const results = Array.from({ length: 8 }, (_, i) => ({
      title: `Title ${i}`,
      url: `https://example.com/${i}`,
      content: `content ${i}`,
    }));
    results[0] = { ...results[0], ...{ snippet: "snip 0" } } as (typeof results)[number];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results }) }),
    );

    const out = await searchWeb("hello world");
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual({ title: "Title 0", url: "https://example.com/0", snippet: "snip 0" });
    expect(out[1].snippet).toBe("content 1");
  });

  it("sends the query param and bearer key when configured", async () => {
    process.env.WEB_SEARCH_URL = "https://search.example/api";
    process.env.WEB_SEARCH_API_KEY = "secret-key";
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [] }) });
    vi.stubGlobal("fetch", fetchMock);

    await searchWeb("query text");

    const [urlArg, initArg] = fetchMock.mock.calls[0];
    expect(String(urlArg)).toContain("q=query");
    expect(initArg.headers.authorization).toBe("Bearer secret-key");
  });

  it("returns [] on a non-ok response", async () => {
    process.env.WEB_SEARCH_URL = "https://search.example/api";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    await expect(searchWeb("x")).resolves.toEqual([]);
  });

  it("returns [] when fetch throws", async () => {
    process.env.WEB_SEARCH_URL = "https://search.example/api";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network")));
    await expect(searchWeb("x")).resolves.toEqual([]);
  });
});
