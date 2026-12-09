
/** Presentation-only helpers shared by Server Components. */

export function relativeTime(value: Date | string): string {
  const then = typeof value === "string" ? new Date(value) : value;
  const seconds = Math.round((Date.now() - then.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.round(months / 12)}y ago`;
}

export function tierClass(tier: string): string {
  return `badge-tier tier-${tier}`;
}

export function channelLabel(type: string): string {
  switch (type) {
    case "CORE_WORK":
      return "Core Work";
    case "SPECIALISED":
      return "Specialised";
    case "DREAM_LAB":
      return "Dream Lab";
    default:
      return type;
  }
}

export function excerpt(body: string, max = 180): string {
  return body.length > max ? `${body.slice(0, max).trimEnd()}…` : body;
}
