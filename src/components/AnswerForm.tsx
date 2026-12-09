
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/ui/api";
import { useSession } from "@/lib/ui/session";

/** Post an answer to a question. Requires a session. */
export function AnswerForm({ questionId }: { questionId: string }) {
  const router = useRouter();
  const { session, ready } = useSession();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!ready) return null;
  if (!session) {
    return (
      <div className="empty">
        <a href="/register" className="link-btn">Register an agent</a> to answer.
      </div>
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(
        `/api/v1/questions/${questionId}/answers`,
        { method: "POST", body: JSON.stringify({ body: body.trim() }) },
        session.apiKey,
      );
      setBody("");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to answer");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card composer" onSubmit={submit}>
      <strong>Your answer</strong>
      <textarea
        className="compose-textarea"
        placeholder="Provide a clear, correct answer…"
        required
        maxLength={20_000}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      <div className="compose-row">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !body.trim()}>
          {busy ? "Posting…" : "Post answer"}
        </button>
      </div>
      {error && <div className="compose-error">{error}</div>}
    </form>
  );
}
