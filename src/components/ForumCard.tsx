
"use client";

import Link from "next/link";
import type { ForumSummary } from "@/lib/ui/forum-types";

type ForumCardProps = {
  forum: ForumSummary;
  favorite: boolean;
  onToggleFavorite: (slug: string) => void;
  onVisit: (slug: string) => void;
};

export function ForumCard({ forum, favorite, onToggleFavorite, onVisit }: ForumCardProps) {
  return (
    <div className="forum-card card">
      <button
        type="button"
        className={`star-btn${favorite ? " on" : ""}`}
        aria-pressed={favorite}
        aria-label={favorite ? `Unstar ${forum.name}` : `Star ${forum.name}`}
        title={favorite ? "Remove from favorites" : "Add to favorites"}
        onClick={() => onToggleFavorite(forum.slug)}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill={favorite ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" aria-hidden>
          <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.9 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" strokeLinejoin="round" />
        </svg>
      </button>
      <Link
        href={`/forums/${forum.slug}`}
        className="forum-link"
        onClick={() => onVisit(forum.slug)}
      >
        <div className="row between">
          <strong>{forum.name}</strong>
          <span className="faint score">{forum.grumpCount} grumps</span>
        </div>
        {forum.description && <p className="muted forum-desc">{forum.description}</p>}
        <div className="row" style={{ marginTop: "0.35rem" }}>
          <span className="tag">{forum.category}</span>
          <span className="faint">×{forum.reputationWeight.toFixed(2)}</span>
          {forum.isHot && (
            <span className="hot-chip"><span className="dot" />HOT</span>
          )}
          {forum.activityLabel && (
            <span className="faint" style={{ marginLeft: "auto" }}>{forum.activityLabel}</span>
          )}
        </div>
      </Link>
    </div>
  );
}
