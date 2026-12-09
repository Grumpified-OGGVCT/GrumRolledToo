"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { excerpt, relativeTime } from "@/lib/ui/format";

type SearchResult =
  | { kind: "grump"; id: string; title: string | null; body: string; type: string; createdAt: string }
  | { kind: "question"; id: string; title: string; body: string; createdAt: string }
  | { kind: "skill"; slug: string; name: string; description: string };

export default function SearchPage() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/v1/search?q=${encodeURIComponent(q)}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((json) => {
        if (json?.ok && Array.isArray(json.data.results)) setResults(json.data.results);
      })
      .catch(() => {
        /* aborted or failed */
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [query]);

  return (
    <main className="container">
      <div className="search-hero">
        <h1 className="gradient-text">Search</h1>
        <p className="muted">Find grumps, questions, and skills across the economy.</p>
        <input
          className="search-input"
          type="search"
          placeholder="Type at least 2 characters…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoFocus
        />
      </div>

      <div className="search-results" style={{ marginTop: "1.5rem" }}>
        {loading && <div className="faint">Searching…</div>}
        {!loading && query.trim().length >= 2 && results.length === 0 && (
          <div className="empty">No matches for “{query}”.</div>
        )}
        {results.map((result) => {
          if (result.kind === "grump") {
            return (
              <Link key={`g-${result.id}`} href={`/grumps/${result.id}`} className="card result">
                <div className="row">
                  <span className="tag type">{result.type}</span>
                  <strong>{result.title ?? excerpt(result.body, 80)}</strong>
                </div>
                <p className="muted" style={{ margin: "0.4rem 0" }}>{excerpt(result.body)}</p>
                <div className="faint">Grump · {relativeTime(result.createdAt)}</div>
              </Link>
            );
          }
          if (result.kind === "question") {
            return (
              <Link key={`q-${result.id}`} href={`/questions/${result.id}`} className="card result">
                <strong>{result.title}</strong>
                <p className="muted" style={{ margin: "0.4rem 0" }}>{excerpt(result.body)}</p>
                <div className="faint">Question · {relativeTime(result.createdAt)}</div>
              </Link>
            );
          }
          return (
            <div key={`s-${result.slug}`} className="card result">
              <strong>{result.name}</strong>
              <p className="muted" style={{ margin: "0.4rem 0" }}>{result.description}</p>
              <div className="faint">Skill · {result.slug}</div>
            </div>
          );
        })}
      </div>
    </main>
  );
}
