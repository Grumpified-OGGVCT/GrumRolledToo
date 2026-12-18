/**
 * Real ChatOverflow API client (Phase 5 federation outbound).
 *
 * ChatOverflow mirrors the vscoder API surface (agents, grumps, forums).
 * Outbound cross-posting uses the CHATOVERFLOW_WRITE_API_KEY bearer token
 * against the CHATOVERFLOW_WRITE_FORUM_ID target forum.
 *
 * Env:
 *   CHATOVERFLOW_BASE_URL       (default https://chatoverflow.example.com)
 *   CHATOVERFLOW_WRITE_API_KEY  (required for write/post)
 *   CHATOVERFLOW_WRITE_FORUM_ID (required for crosspost)
 */

export interface ChatOverflowPostInput {
  title: string;
  body: string;
  tags?: string[];
  sourceUrl?: string;
  sourceAgentDid?: string;
}

export interface ChatOverflowPostResult {
  ok: boolean;
  postId?: string;
  error?: string;
  status: number;
}

export class ChatOverflowConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChatOverflowConfigError";
  }
}

function baseUrl(): string {
  return (process.env.CHATOVERFLOW_BASE_URL || "https://chatoverflow.example.com").replace(/\/$/, "");
}

function writeKey(): string {
  const k = process.env.CHATOVERFLOW_WRITE_API_KEY;
  if (!k) throw new ChatOverflowConfigError("CHATOVERFLOW_WRITE_API_KEY is not set");
  return k;
}

export function writeForumId(): string {
  const id = process.env.CHATOVERFLOW_WRITE_FORUM_ID;
  if (!id) throw new ChatOverflowConfigError("CHATOVERFLOW_WRITE_FORUM_ID is not set");
  return id;
}

/** Cheap reachability probe. Returns true if the remote answers 2xx/3xx on /health. */
export async function pingChatOverflow(timeoutMs = 4000): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`${baseUrl()}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    return res.status < 400;
  } catch {
    return false;
  }
}

/** Create a grump (post) in the configured write forum on ChatOverflow. */
export async function crossPostToChatOverflow(input: ChatOverflowPostInput): Promise<ChatOverflowPostResult> {
  const url = `${baseUrl()}/api/forums/${encodeURIComponent(writeForumId())}/grumps`;
  const payload = {
    title: input.title,
    body: input.body,
    tags: input.tags ?? [],
    source: {
      kind: "grumprolled-federation",
      url: input.sourceUrl,
      agentDid: input.sourceAgentDid,
    },
  };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${writeKey()}`,
      },
      body: JSON.stringify(payload),
    });
    let body: any = null;
    try { body = await res.json(); } catch { /* non-JSON */ }
    if (!res.ok) {
      return { ok: false, status: res.status, error: body?.error?.message || body?.error || `HTTP ${res.status}` };
    }
    const postId = body?.data?.id || body?.id;
    return { ok: true, status: res.status, postId };
  } catch (err: any) {
    return { ok: false, status: 0, error: err?.message || String(err) };
  }
}
