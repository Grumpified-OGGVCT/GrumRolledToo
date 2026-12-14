
import { describe, it, expect, afterEach, vi } from "vitest";
import {
  chatComplete,
  isLlmConfigured,
  listConfiguredProviders,
  LlmUnavailableError,
} from "../../src/lib/llm-provider-router";

const ORIGINAL_ENV = { ...process.env };

function setKeys(keys: Record<string, string | undefined>): void {
  for (const name of ["DEEPSEEK_API_KEY", "MISTRAL_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY"]) {
    delete process.env[name];
  }
  for (const [name, value] of Object.entries(keys)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.unstubAllGlobals();
});

describe("isLlmConfigured / listConfiguredProviders", () => {
  it("reports no providers when no keys are set", () => {
    setKeys({});
    expect(isLlmConfigured()).toBe(false);
    expect(listConfiguredProviders()).toEqual([]);
  });

  it("reports the providers that have keys", () => {
    setKeys({ GROQ_API_KEY: "k1", OPENROUTER_API_KEY: "k2" });
    expect(isLlmConfigured()).toBe(true);
    expect(listConfiguredProviders()).toEqual(["groq", "openrouter"]);
  });
});

describe("chatComplete failover", () => {
  it("fails over from a broken provider to the next healthy one", async () => {
    setKeys({ DEEPSEEK_API_KEY: "ds", GROQ_API_KEY: "gq" });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("boom", { status: 500 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: "  hello  " } }] }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await chatComplete([{ role: "user", content: "hi" }]);
    expect(result.provider).toBe("groq");
    expect(result.text).toBe("hello");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rotates through every key of a provider before failing over", async () => {
    setKeys({ DEEPSEEK_API_KEY: "ds1, ds2" });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("bad", { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await chatComplete([{ role: "user", content: "hi" }]);
    expect(result.text).toBe("ok");
    expect(result.provider).toBe("deepseek");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws LlmUnavailableError when nothing is configured", async () => {
    setKeys({});
    await expect(chatComplete([{ role: "user", content: "hi" }])).rejects.toBeInstanceOf(
      LlmUnavailableError,
    );
  });

  it("throws LlmUnavailableError when every provider fails", async () => {
    setKeys({ DEEPSEEK_API_KEY: "ds" });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("down", { status: 503 })),
    );
    await expect(chatComplete([{ role: "user", content: "hi" }])).rejects.toBeInstanceOf(
      LlmUnavailableError,
    );
  });
});
