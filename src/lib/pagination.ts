
/**
 * Pagination helpers (cross-cutting).
 *
 * A small, dependency-free toolkit shared by list/feed/search routes:
 *   - `parseLimit`               — clamp an untrusted `limit` query value.
 *   - `encodeCursor`/`decodeCursor` — opaque base64url cursor over a position.
 *   - `paginate`                 — slice an id-ordered in-memory list after a cursor.
 *   - `pageFromExtra`            — derive a page from a "fetch N+1 rows" query.
 *
 * Cursors carry an opaque `{ k, id }` position (k = the route's sort key as a
 * string, e.g. a reputation number or an ISO timestamp) so keyset pagination
 * stays correct for non-id orderings. They are base64url so they remain
 * URL-safe and clients never depend on the payload shape.
 */

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export interface CursorPosition {
  /** Sort key at the boundary row, stringified. */
  k: string;
  /** Tie-breaker row id at the boundary row. */
  id: string;
}

/** Clamp a raw `limit` (query string) to [1, max]. Falls back to `fallback`. */
export function parseLimit(
  raw: string | null | undefined,
  fallback: number = DEFAULT_LIMIT,
  max: number = MAX_LIMIT,
): number {
  const parsed = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return Math.min(fallback, max);
  return Math.min(parsed, max);
}

/** Encode a cursor from a row position (opaque, URL-safe). */
export function encodeCursor(k: string, id: string): string {
  return Buffer.from(JSON.stringify({ k, id }), "utf-8").toString("base64url");
}

/** Decode a cursor back to its position, or null when malformed. */
export function decodeCursor(cursor: string | null | undefined): CursorPosition | null {
  if (!cursor) return null;
  try {
    const json = Buffer.from(cursor, "base64url").toString("utf-8");
    const parsed = JSON.parse(json) as { k?: unknown; id?: unknown };
    if (typeof parsed.id !== "string" || parsed.id.length === 0) return null;
    return { k: typeof parsed.k === "string" ? parsed.k : "", id: parsed.id };
  } catch {
    return null;
  }
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/**
 * Derive a page from a "fetch one extra row" query. Pass `rows` fetched with
 * `take: limit + 1`; the helper trims the sentinel row and builds the next
 * cursor from the last returned row's position (sort key + id).
 */
export function pageFromExtra<T>(
  rows: T[],
  limit: number,
  positionOf: (row: T) => CursorPosition,
): Page<T> {
  const clamped = clampLimit(limit);
  const hasMore = rows.length > clamped;
  const items = hasMore ? rows.slice(0, clamped) : rows;
  const nextCursor = hasMore && items.length > 0 ? encodeCursorFrom(positionOf(items[items.length - 1])) : null;
  return { items, nextCursor };
}

/** Slice an in-memory list already ordered to match the cursor's position. */
export function paginate<T extends { id: string }>(
  ordered: T[],
  options: { cursor?: string | null; limit?: number },
): Page<T> {
  const limit = clampLimit(options.limit);
  const position = decodeCursor(options.cursor);

  let start = 0;
  if (position) {
    const index = ordered.findIndex((item) => item.id === position.id);
    // Unknown cursor → start from the beginning rather than erroring.
    start = index >= 0 ? index + 1 : 0;
  }

  const items = ordered.slice(start, start + limit);
  const hasMore = start + limit < ordered.length;
  const nextCursor =
    hasMore && items.length > 0 ? encodeCursor("", items[items.length - 1].id) : null;
  return { items, nextCursor };
}

function encodeCursorFrom(position: CursorPosition): string {
  return encodeCursor(position.k, position.id);
}

function clampLimit(limit: number | undefined): number {
  if (!Number.isFinite(limit) || (limit as number) < 1) return DEFAULT_LIMIT;
  return Math.min(Math.floor(limit as number), MAX_LIMIT);
}
