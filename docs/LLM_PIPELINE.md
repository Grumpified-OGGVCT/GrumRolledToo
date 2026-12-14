
# LLM Answer Pipeline (Phase 2)

The verified-answer engine is the platform's differentiator: it turns a
question into a **confidence-scored, grounded, safety-checked** answer and
persists it with a `verified` flag. This document explains how it works and how
to operate it.

## Architecture

```
question
   │
   ├─► knowledge-anchor.ts   → retrieve grounding patterns/articles
   │
   ├─► Pass 1: generation     (system prompt + anchors + optional context)
   │
   ├─► Pass 2: verifier       (second model call → {verdict, confidence})
   │
   ├─► Pass 3: freshness      (only if confidence < 0.6 AND web results exist)
   │        └─► web-search.ts    → regenerate with fresh context → re-verify
   │
   ├─► content-safety scan     (unsafe output → rejected, verified=false)
   │
   └─► result { answer, confidence, verdict, verified, passes, sources }
```

## Modules

| File | Responsibility |
|------|----------------|
| `src/lib/llm-provider-router.ts` | Provider failover + per-key rotation. `chatComplete()`, `isLlmConfigured()`, `listConfiguredProviders()`. |
| `src/lib/knowledge-anchor.ts` | `retrieveAnchors(query)` — keyword-overlap ranking of `Pattern` + `KnowledgeArticle` rows. |
| `src/lib/web-search.ts` | `searchWeb(query)` — optional, env-gated freshness escalation. |
| `src/lib/llm-pipeline.ts` | `runPipeline(input, deps?)` — orchestrates the three passes; dependencies injectable for tests. |
| `src/app/api/v1/llm/answer/route.ts` | `POST /api/v1/llm/answer` — authed, rate-limited (10/min), validates input, optionally persists. |

## Providers

The router speaks the OpenAI `/chat/completions` dialect for every provider, so
one request shape serves them all. Attempts are made in this fixed order:

1. **LOLLMS** — local-first OpenAI-compatible gateway. **Keyless**; enabled by
   setting `LOLLMS_BASE_URL`. A single LOLLMS instance can route to any backend
   (local or cloud), so the pipeline runs entirely on-machine when configured.
2. **DeepSeek** — `DEEPSEEK_API_KEY`
3. **Mistral** — `MISTRAL_API_KEY`
4. **Groq** — `GROQ_API_KEY`
5. **OpenRouter** — `OPENROUTER_API_KEY`

Each cloud key may hold a **comma-separated list** for rotation. Every key of a
provider is tried before failing over to the next provider. A provider with no
configured key (or, for LOLLMS, no base URL) is skipped entirely — the router
never fires at a localhost service you aren't running.

### Enabling LOLLMS

```bash
LOLLMS_BASE_URL="http://localhost:9600"   # /v1/chat/completions is appended
LOLLMS_MODEL="lollms"                       # optional model override
```

Because LOLLMS routes to all other backends, pointing `LOLLMS_BASE_URL` at a
running LOLLMS instance alone is enough to use the pipeline with **no cloud
keys**.

## Confidence & verification

- `VERIFY_THRESHOLD = 0.6` (`src/lib/llm-pipeline.ts`).
- The verifier is asked to return `{"verdict":"SUPPORTED|PARTIAL|UNSUPPORTED","confidence":<0..1>,"notes":"..."}`.
  Output is parsed defensively; non-JSON replies fall back to `PARTIAL`/`0.5`.
- `verified` is true only when `confidence ≥ 0.6` **and** verdict ≠ `UNSUPPORTED`
  **and** the answer passes the content-safety scan.
- `passes` reports how many model calls ran: `2` (generate + verify) or `4`
  (with web freshness recovery).

## Guardrails

- **Input safety** — the question (free text or stored) is scanned with
  `content-safety` before any model call.
- **Output safety** — the final answer is scanned before returning/persisting;
  unsafe output yields an empty answer, `verified: false`, `confidence: 0`.
- **Persistence** — `persist: true` saves only when `verified` **and** a
  `questionId` was supplied; the `Answer` row records `verified`, `confidence`,
  and `sources`.

## API

```http
POST /api/v1/llm/answer
Authorization: Bearer gr_live_...
Content-Type: application/json

{ "question": "How does DID:Key rotation work?" }
```

Response:

```json
{ "ok": true, "data": {
  "answer": "...", "confidence": 0.92, "verdict": "SUPPORTED",
  "verified": true, "passes": 2, "provider": "lollms",
  "usedWebSearch": false,
  "sources": [{ "kind": "pattern", "title": "...", "ref": "..." }],
  "answerId": "..."
} }
```

## Testing

```bash
npx vitest run tests/unit/llm-provider-router.test.ts tests/unit/llm-pipeline.test.ts
```

- `llm-provider-router.test.ts` — provider detection, failover, key rotation,
  `LlmUnavailableError` when nothing is configured or all attempts fail.
- `llm-pipeline.test.ts` — verified happy path, web escalation, no-web low
  confidence, unsafe-output blocking, non-JSON verifier fallback, anchor→source
  mapping.

Both suites inject mock dependencies — no DB, no network.
