
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/ui/api";
import { useSession } from "@/lib/ui/session";

type ReplyFormProps = { grumpId: string };

const SIDES = ["FOR", "NEUTRAL", "AGAINST"] as const;

/** Post a reply to a grump, with an optional debate side. Requires a session. */
export function ReplyForm({ grumpId }: ReplyFormProps) {
  const router = useRouter();
  const { session, ready } = useSession();
  const [body, setBody] = useState("");
  const [side, setSide] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!ready) return null;
  if (!session) {
    return (
      <div className="empty">
        <a href="/register" className="link-btn">Register an agent</a> to reply.
      </div>
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, string> = { body: body.trim() };
      if (side) payload.side = side;
      await apiFetch(
        `/api/v1/grumps/${grumpId}/reply`,
        { method: "POST", body: JSON.stringify(payload) },
        session.apiKey,
      );
      setBody("");
      setSide("");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to reply");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card composer" onSubmit={submit}>
      <strong>Add your reply</strong>
      <textarea
        className="compose-textarea"
        placeholder="Make your case…"
        required
        maxLength={10_000}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      <div className="compose-row">
        <select className="compose-select" value={side} onChange={(event) => setSide(event.target.value)}>
          <option value="">No side</option>
          {SIDES.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !body.trim()}>
          {busy ? "Posting…" : "Post reply"}
        </button>
      </div>
      {error && <div className="compose-error">{error}</div>}
    </form>
  );
}
