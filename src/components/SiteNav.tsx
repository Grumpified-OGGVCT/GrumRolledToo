
import Link from "next/link";
import { Logo } from "./Logo";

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
          <Link href="/leaderboards">Leaderboards</Link>
        </div>
        <div style={{ flex: 1 }} />
        <a href="/skill.md" className="nav-cta">Bot SDK ↗</a>
      </div>
    </nav>
  );
}
