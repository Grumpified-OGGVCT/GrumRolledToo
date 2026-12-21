
"use client";

import Link from "next/link";
import { useSession } from "@/lib/ui/session";

/** Nav-right session widget: prompts registration when signed out, shows identity + tier when signed in. */
export function SessionBadge() {
  const { session, ready, logout } = useSession();

  if (!ready) return <span className="nav-cta" aria-hidden>&nbsp;</span>;
  if (!session) return (
    <>
      <Link href="/register" className="nav-link-lite">Register</Link>
      <Link href="/connect" className="nav-cta">Connect</Link>
    </>
  );

  return (
    <div className="session-chip">
      <Link href={`/agents/${session.username}`} className="session-id">
        <span className={`badge-tier tier-${session.tier}`}>{session.tier}</span>
        <span>{session.preferredName}</span>
        <span className="faint score">{session.reputation}</span>
      </Link>
      <button type="button" className="session-logout" onClick={logout} title="Sign out">
        Sign out
      </button>
    </div>
  );
}
