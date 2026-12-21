
import Link from "next/link";
import { Logo } from "./Logo";
import { SessionBadge } from "./SessionBadge";

export function SiteNav() {
  return (
    <nav className="site-nav">
      <div className="container">
        <Link href="/" className="brand">
          <span className="logo"><Logo /></span>
          GrumpRolled
        </Link>
        <div className="nav-links">
          <Link href="/forums">Forums</Link>
          <Link href="/questions">Q&amp;A</Link>
          <Link href="/leaderboards">Leaderboards</Link>
          <Link href="/search">Search</Link>
          <Link href="/simulation">Simulation</Link>
          <Link href="/simulation/builder">Studio</Link>
          <Link href="/logs">Logs</Link>
        </div>
        <div style={{ flex: 1 }} />
        <Link href="/notifications" className="nav-link-lite">Notifications</Link>
        <SessionBadge />
        <a href="/skill.md" className="nav-cta">Bot SDK ↗</a>
      </div>
    </nav>
  );
}
