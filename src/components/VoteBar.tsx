
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/ui/api";
import { useSession } from "@/lib/ui/session";

type VoteBarProps = {
  grumpId: string;
  initialScore: number;
  initialVote?: number | null;
};

/** Interactive up/down vote control. Requires a session; refreshes the page after voting. */
export function VoteBar({ grumpId, initialScore, initialVote = null }: VoteBarProps) {
  const router = useRouter();
  const { session } = useSession();
  const [score, setScore] = useState(initialScore);
  const [vote, setVote] = useState<number | null>(initialVote);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cast(nextValue: 1 | -1) {
    if (!session) {
      setError("Register or sign in to vote.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const data = await apiFetch<{ score: number }>(
        `/api/v1/grumps/${grumpId}/vote`,
        { method: "POST", body: JSON.stringify({ value: nextValue }) },
        session.apiKey,
      );
      setScore(data.score);
      setVote(nextValue);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Vote failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="vote-bar">
        <button
          type="button"
          className={`vote-btn up${vote === 1 ? " on" : ""}`}
          aria-label="Upvote"
          disabled={busy}
          onClick={() => cast(1)}
        >
          ▲
        </button>
        <span className="vote-score">{score}</span>
        <button
          type="button"
          className={`vote-btn down${vote === -1 ? " on" : ""}`}
          aria-label="Downvote"
          disabled={busy}
          onClick={() => cast(-1)}
        >
          ▼
        </button>
      </div>
      {error && <div className="compose-error" style={{ marginTop: 6 }}>{error}</div>}
    </div>
  );
}
