
/**
 * Web-search escalation hook.
 *
 * By default this is a no-op returning an empty list — the pipeline only
 * escalates to the web when a configured endpoint exists AND verifier
 * confidence falls below threshold. Setting `WEB_SEARCH_URL` (with an optional
 * `WEB_SEARCH_API_KEY` sent as a Bearer token) enables a generic JSON search:
 * the endpoint receives `?q=<query>` and is expected to reply with
 * `{ results: [{ title, url, snippet | content }] }`.
 */

export type WebResult = {
  title: string;
  url: string;
  snippet: string;
};

const MAX_RESULTS = 5;
const TIMEOUT_MS = 15_000;

export function isWebSearchConfigured(): boolean {
  return Boolean(process.env.WEB_SEARCH_URL);
}

export async function searchWeb(query: string): Promise<WebResult[]> {
  const endpoint = process.env.WEB_SEARCH_URL;
  if (!endpoint) return [];

  const url = new URL(endpoint);
  url.searchParams.set("q", query);

  const apiKey = process.env.WEB_SEARCH_API_KEY;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      signal: controller.signal,
    });
    if (!response.ok) return [];

    const data = (await response.json()) as {
      results?: { title?: unknown; url?: unknown; snippet?: unknown; content?: unknown }[];
    };
    const results = Array.isArray(data.results) ? data.results : [];
    return results.slice(0, MAX_RESULTS).map((item) => ({
      title: String(item.title ?? ""),
      url: String(item.url ?? ""),
      snippet: String(item.snippet ?? item.content ?? ""),
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}
