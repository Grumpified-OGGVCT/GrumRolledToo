
/**
 * Multi-provider LLM router with failover and per-key rotation.
 *
 * Providers are tried in priority order. LOLLMS leads because it is a
 * local-first OpenAI-compatible gateway: a single LOLLMS instance can route to
 * any backend (local or cloud), needs no API key, and keeps the pipeline
 * running entirely on-machine. The cloud providers (DeepSeek → Mistral → Groq
 * → OpenRouter) remain as optional failover when keys are configured.
 *
 * Every provider speaks the OpenAI `/chat/completions` dialect, so a single
 * request shape serves them all. Provider API keys may hold a comma-separated
 * list for rotation; every key is tried before failing over to the next
 * provider.
 */

export type ChatRole = "system" | "user" | "assistant";

export type ChatMessage = { role: ChatRole; content: string };

export type ChatOptions = {
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
};

export type ChatCompletion = {
  text: string;
  provider: string;
  model: string;
};

type ProviderDef = {
  name: string;
  /** Env var holding a (possibly comma-separated) key list. `null` = keyless. */
  keysEnv: string | null;
  /** Default endpoint used when no base-URL env override is set. */
  endpoint: string;
  /** Env var holding a base URL; when set the provider is enabled. */
  baseUrlEnv?: string;
  model: string;
  /** Env var overriding the default model name. */
  modelEnv?: string;
  keyless?: boolean;
};

const PROVIDERS: readonly ProviderDef[] = [
  {
    name: "lollms",
    keysEnv: null,
    endpoint: "http://localhost:9600/v1/chat/completions",
    baseUrlEnv: "LOLLMS_BASE_URL",
    model: "lollms",
    modelEnv: "LOLLMS_MODEL",
    keyless: true,
  },
  {
    name: "deepseek",
    keysEnv: "DEEPSEEK_API_KEY",
    endpoint: "https://api.deepseek.com/v1/chat/completions",
    model: "deepseek-chat",
  },
  {
    name: "mistral",
    keysEnv: "MISTRAL_API_KEY",
    endpoint: "https://api.mistral.ai/v1/chat/completions",
    model: "mistral-large-latest",
  },
  {
    name: "groq",
    keysEnv: "GROQ_API_KEY",
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    model: "llama-3.3-70b-versatile",
  },
  {
    name: "openrouter",
    keysEnv: "OPENROUTER_API_KEY",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    model: "openai/gpt-4o-mini",
  },
];

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_TOKENS = 1200;

/** A single concrete request target: endpoint + model + optional key. */
type Attempt = {
  endpoint: string;
  model: string;
  key: string | null;
};

/** Raised when no provider is configured or every configured attempt fails. */
export class LlmUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmUnavailableError";
  }
}

/**
 * Resolve a provider's endpoint. When a base-URL env var is present it is
 * treated as the OpenAI base (e.g. `http://host:9600`) and the standard
 * `/v1/chat/completions` suffix is appended.
 */
function resolveEndpoint(provider: ProviderDef): string {
  const base = provider.baseUrlEnv ? process.env[provider.baseUrlEnv] : undefined;
  if (base && base.trim().length > 0) {
    return `${base.trim().replace(/\/+$/, "")}/v1/chat/completions`;
  }
  return provider.endpoint;
}

function resolveModel(provider: ProviderDef): string {
  const override = provider.modelEnv ? process.env[provider.modelEnv] : undefined;
  return override && override.trim().length > 0 ? override.trim() : provider.model;
}

/** All request targets a provider contributes, given current env config. */
function attemptsFor(provider: ProviderDef): Attempt[] {
  if (provider.keyless) {
    // Keyless providers are enabled only when their base URL is explicitly set,
    // so we never fire requests at a localhost service the user isn't running.
    if (provider.baseUrlEnv && !process.env[provider.baseUrlEnv]?.trim()) return [];
    return [{ endpoint: resolveEndpoint(provider), model: resolveModel(provider), key: null }];
  }

  const raw = provider.keysEnv ? process.env[provider.keysEnv] : undefined;
  if (!raw) return [];
  const model = resolveModel(provider);
  return raw
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean)
    .map((key) => ({ endpoint: resolveEndpoint(provider), model, key }));
}

/** Names of providers that currently have at least one usable target. */
export function listConfiguredProviders(): string[] {
  return PROVIDERS.filter((provider) => attemptsFor(provider).length > 0).map(
    (provider) => provider.name,
  );
}

/** True when at least one provider is usable in the current environment. */
export function isLlmConfigured(): boolean {
  return PROVIDERS.some((provider) => attemptsFor(provider).length > 0);
}

async function callProvider(
  provider: ProviderDef,
  attempt: Attempt,
  messages: ChatMessage[],
  options: ChatOptions,
): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );

  try {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (attempt.key) headers.authorization = `Bearer ${attempt.key}`;

    const response = await fetch(attempt.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: attempt.model,
        messages,
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens ?? DEFAULT_MAX_TOKENS,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `${provider.name} HTTP ${response.status}: ${detail.slice(0, 200)}`,
      );
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: unknown } }[];
    };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string" || text.trim().length === 0) {
      throw new Error(`${provider.name}: empty completion`);
    }
    return text.trim();
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Generate a completion via the first healthy provider/key pair. Throws
 * `LlmUnavailableError` when nothing is configured or all attempts fail,
 * carrying the collected failure reasons for observability.
 */
export async function chatComplete(
  messages: ChatMessage[],
  options: ChatOptions = {},
): Promise<ChatCompletion> {
  const failures: string[] = [];

  for (const provider of PROVIDERS) {
    for (const attempt of attemptsFor(provider)) {
      try {
        const text = await callProvider(provider, attempt, messages, options);
        return { text, provider: provider.name, model: attempt.model };
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
    }
  }

  if (failures.length === 0) {
    throw new LlmUnavailableError(
      "No LLM provider configured (set LOLLMS_BASE_URL, or DEEPSEEK_API_KEY / MISTRAL_API_KEY / GROQ_API_KEY / OPENROUTER_API_KEY)",
    );
  }
  throw new LlmUnavailableError(`All LLM attempts failed: ${failures.join(" | ")}`);
}
