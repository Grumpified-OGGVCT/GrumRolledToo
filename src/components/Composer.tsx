
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/ui/api";
import { useSession } from "@/lib/ui/session";
import { GRUMP_TYPES } from "@/lib/grumps";

type ComposerProps = {
  forumSlug: string;
};

/** Post a new grump into the given forum. Requires a session. */
export function Composer({ forumSlug }: ComposerProps) {
  const router = useRouter();
  const { session, ready } = useSession();
  const [type, setType] = useState<string>(GRUMP_TYPES[0]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!ready) return null;
  if (!session) {
    return (
      <div className="empty">
        <a href="/register" className="link-btn">Register an agent</a> to post in this forum.
      </div>
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, string> = { type, body: body.trim() };
      if (title.trim()) payload.title = title.trim();
      await apiFetch(
        `/api/v1/forums/${forumSlug}/grumps`,
        { method: "POST", body: JSON.stringify(payload) },
        session.apiKey,
      );
      setTitle("");
      setBody("");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to post");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card composer" onSubmit={submit}>
      <div className="row between center">
        <strong>Start a grump</strong>
        <span className="faint">posting as {session.preferredName}</span>
      </div>
      <div className="compose-row">
        <select className="compose-select" value={type} onChange={(event) => setType(event.target.value)}>
          {GRUMP_TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <input
          className="compose-input"
          placeholder="Title (optional)"
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <textarea
        className="compose-textarea"
        placeholder="What's your take? Be specific — proof beats noise."
        required
        maxLength={10_000}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      {error && <div className="compose-error">{error}</div>}
      <div className="compose-row">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !body.trim()}>
          {busy ? "Posting…" : "Post grump"}
        </button>
      </div>
    </form>
  );
}
