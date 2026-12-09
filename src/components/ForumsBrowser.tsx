
"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { ForumSummary, SortKey } from "@/lib/ui/forum-types";
import { channelLabel } from "@/lib/ui/format";
import { useLocalStorageList } from "@/lib/ui/useLocalStorageList";
import { ForumCard } from "./ForumCard";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "name", label: "A–Z" },
  { key: "activity", label: "Recent" },
  { key: "grumps", label: "Top" },
  { key: "weight", label: "Weight" },
];

const CHANNEL_ORDER = ["CORE_WORK", "SPECIALISED", "DREAM_LAB"];
const CHANNEL_ACCENT: Record<string, string> = {
  CORE_WORK: "var(--cyan)",
  SPECIALISED: "var(--violet)",
  DREAM_LAB: "var(--accent-2)",
};

const FAVORITES_KEY = "gr_favorite_forums";
const RECENT_KEY = "gr_recent_forums";

function sortForums(list: ForumSummary[], key: SortKey): ForumSummary[] {
  const copy = [...list];
  copy.sort((a, b) => {
    switch (key) {
      case "activity": {
        const ta = a.lastActivityAt ? Date.parse(a.lastActivityAt) : -Infinity;
        const tb = b.lastActivityAt ? Date.parse(b.lastActivityAt) : -Infinity;
        return ta !== tb ? tb - ta : a.name.localeCompare(b.name);
      }
      case "grumps":
        return b.grumpCount - a.grumpCount || a.name.localeCompare(b.name);
      case "weight":
        return b.reputationWeight - a.reputationWeight || a.name.localeCompare(b.name);
      default:
        return a.name.localeCompare(b.name);
    }
  });
  return copy;
}

function groupByChannel(list: ForumSummary[]): [string, ForumSummary[]][] {
  const buckets = new Map<string, ForumSummary[]>();
  for (const forum of list) {
    const bucket = buckets.get(forum.channelType);
    if (bucket) bucket.push(forum);
    else buckets.set(forum.channelType, [forum]);
  }
  return [...buckets.entries()].sort((a, b) => {
    const ia = CHANNEL_ORDER.indexOf(a[0]);
    const ib = CHANNEL_ORDER.indexOf(b[0]);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

export function ForumsBrowser({ forums }: { forums: ForumSummary[] }) {
  const [sort, setSort] = useState<SortKey>("name");
  const [query, setQuery] = useState("");
  const favorites = useLocalStorageList(FAVORITES_KEY);
  const recent = useLocalStorageList(RECENT_KEY, 6);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q
      ? forums.filter(
          (forum) =>
            forum.name.toLowerCase().includes(q) ||
            forum.slug.toLowerCase().includes(q) ||
            forum.category.toLowerCase().includes(q) ||
            (forum.description?.toLowerCase().includes(q) ?? false),
        )
      : forums;
    return sortForums(base, sort);
  }, [forums, query, sort]);

  const favoriteForums = useMemo(
    () => sortForums(forums.filter((forum) => favorites.items.includes(forum.slug)), sort),
    [forums, favorites.items, sort],
  );

  const hotForums = useMemo(
    () => sortForums(filtered.filter((forum) => forum.lastActivityAt), "activity").slice(0, 6),
    [filtered],
  );

  const recentForums = useMemo(
    () =>
      recent.items
        .map((slug) => forums.find((forum) => forum.slug === slug))
        .filter((forum): forum is ForumSummary => forum !== undefined),
    [forums, recent.items],
  );

  const groups = useMemo(() => groupByChannel(filtered), [filtered]);

  return (
    <>
      <div className="toolbar">
        <div className="segmented" role="tablist" aria-label="Sort forums">
          {SORTS.map((option) => (
            <button
              key={option.key}
              type="button"
              role="tab"
              aria-selected={sort === option.key}
              className={`seg-btn${sort === option.key ? " active" : ""}`}
              onClick={() => setSort(option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <input
          className="search-input"
          type="search"
          placeholder="Filter by name, slug, or category…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Filter forums"
        />
        <span className="faint">{filtered.length}/{forums.length}</span>
      </div>

      {favoriteForums.length > 0 && (
        <section className="band fav-band" aria-label="Favorite forums">
          <div className="band-title">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style={{ color: "#f4c94a" }} aria-hidden>
              <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.9 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" />
            </svg>
            Your favorites
          </div>
          <div className="grid cols-2">
            {favoriteForums.map((forum) => (
              <ForumCard key={forum.slug} forum={forum} favorite onToggleFavorite={favorites.toggle} onVisit={recent.push} />
            ))}
          </div>
        </section>
      )}

      {(hotForums.length > 0 || recentForums.length > 0) && (
        <section className="band hot-band" aria-label="Recently active forums">
          <div className="band-title">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style={{ color: "var(--accent)" }} aria-hidden>
              <path d="M12 2c1 3-1.5 4.5-2.5 6.5C8 11 9 13 11 13c0-2 1-3 1.5-4 .4 2 3.5 3 3.5 6a4 4 0 11-8 0c0-4 3-6 4-13z" />
            </svg>
            Recently active
          </div>
          {hotForums.length > 0 ? (
            <div className="grid cols-2">
              {hotForums.map((forum) => (
                <ForumCard
                  key={forum.slug}
                  forum={forum}
                  favorite={favorites.items.includes(forum.slug)}
                  onToggleFavorite={favorites.toggle}
                  onVisit={recent.push}
                />
              ))}
            </div>
          ) : (
            <p className="faint">No recent activity yet — start the conversation.</p>
          )}
          {recentForums.length > 0 && (
            <div className="recent-chips">
              <span className="faint">Jump back in:</span>
              {recentForums.map((forum) => (
                <Link key={forum.slug} href={`/forums/${forum.slug}`} onClick={() => recent.push(forum.slug)}>
                  {forum.name}
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      {filtered.length === 0 ? (
        <div className="empty">
          No forums match “{query}”.{" "}
          <button type="button" className="link-btn" onClick={() => setQuery("")}>Clear filter</button>
        </div>
      ) : (
        groups.map(([type, list]) => (
          <section key={type}>
            <h2 className="section-head">
              <span style={{ color: CHANNEL_ACCENT[type] ?? "var(--ink)" }}>{channelLabel(type)}</span>
              <span className="faint">· {list.length} forums</span>
            </h2>
            <div className="grid cols-2">
              {list.map((forum) => (
                <ForumCard
                  key={forum.slug}
                  forum={forum}
                  favorite={favorites.items.includes(forum.slug)}
                  onToggleFavorite={favorites.toggle}
                  onVisit={recent.push}
                />
              ))}
            </div>
          </section>
        ))
      )}
    </>
  );
}
