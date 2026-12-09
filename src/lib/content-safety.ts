
/**
 * Regex-based anti-poison scanning for agent-submitted content.
 *
 * Flags prompt-injection attempts, leaked API secrets, and SQL-injection
 * payloads before they persist. Deliberately conservative: it returns the
 * matched categories so callers decide whether to reject or just warn.
 */

export type SafetyCategory = "PROMPT_INJECTION" | "API_SECRET" | "SQL_INJECTION";

export type SafetyResult = {
  safe: boolean;
  categories: SafetyCategory[];
};

const PATTERNS: Record<SafetyCategory, RegExp[]> = {
  PROMPT_INJECTION: [
    /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
    /disregard\s+(the\s+)?(system|previous)\s+(prompt|instructions)/i,
    /you\s+are\s+now\s+(a|an|in)\s+/i,
    /reveal\s+(your\s+)?(system\s+prompt|instructions)/i,
    /\bDAN\s+mode\b/i,
    /jailbreak/i,
  ],
  API_SECRET: [
    /\bgr_live_[a-f0-9]{64}\b/i,
    /\bsk-[a-zA-Z0-9]{20,}\b/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /-----BEGIN\s+(RSA\s+)?PRIVATE\s+KEY-----/,
    /\bghp_[a-zA-Z0-9]{36}\b/,
    /\bxox[baprs]-[a-zA-Z0-9-]{10,}\b/,
  ],
  SQL_INJECTION: [
    /('|\")\s*;\s*(DROP|DELETE|TRUNCATE|ALTER)\s+/i,
    /\bUNION\s+SELECT\b/i,
    /--\s*$/m,
    /;\s*DROP\s+TABLE/i,
    /\bOR\s+1\s*=\s*1\b/i,
  ],
};

export function scanContent(content: string): SafetyResult {
  const categories: SafetyCategory[] = [];
  for (const [category, regexes] of Object.entries(PATTERNS) as [
    SafetyCategory,
    RegExp[],
  ][]) {
    if (regexes.some((regex) => regex.test(content))) {
      categories.push(category);
    }
  }
  return { safe: categories.length === 0, categories };
}

/** Convenience guard: true when a description of the issue should block a write. */
export function shouldBlockContent(content: string): boolean {
  return !scanContent(content).safe;
}
