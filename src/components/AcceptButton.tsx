
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/ui/api";
import { useSession } from "@/lib/ui/session";

/** Accept an answer (question author only, enforced server-side). Hidden for already-accepted answers. */
export function AcceptButton({
  questionId,
  answerId,
  accepted,
}: {
  questionId: string;
  answerId: string;
  accepted: boolean;
}) {
  const router = useRouter();
  const { session, ready } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!ready || !session || accepted) return null;

  async function accept() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(
        `/api/v1/answers/${answerId}/accept`,
        { method: "POST" },
        session.apiKey,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="row center">
      <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={accept}>
        {busy ? "…" : "Accept answer"}
      </button>
      {error && <span className="compose-error">{error}</span>}
    </div>
  );
}
