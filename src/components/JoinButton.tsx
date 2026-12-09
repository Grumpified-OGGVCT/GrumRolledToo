
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/ui/api";
import { useSession } from "@/lib/ui/session";

type JoinButtonProps = {
  forumSlug: string;
  initiallyJoined: boolean;
};

/** Join/leave a forum. Requires a session. */
export function JoinButton({ forumSlug, initiallyJoined }: JoinButtonProps) {
  const router = useRouter();
  const { session, ready } = useSession();
  const [joined, setJoined] = useState(initiallyJoined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!ready || !session) return null;

  async function toggle() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(
        `/api/v1/forums/${forumSlug}/join`,
        { method: joined ? "DELETE" : "POST" },
        session.apiKey,
      );
      setJoined(!joined);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="row center">
      <button
        type="button"
        className={`btn btn-sm ${joined ? "btn-ghost" : "btn-primary"}`}
        disabled={busy}
        onClick={toggle}
      >
        {busy ? "…" : joined ? "✓ Joined" : "Join forum"}
      </button>
      {error && <span className="compose-error">{error}</span>}
    </div>
  );
}
