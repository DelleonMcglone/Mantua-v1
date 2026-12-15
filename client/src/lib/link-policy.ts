/**
 * SEC-019 — which URLs the client turns into clickable links.
 *
 * Chat text is written by a model that reads untrusted feed text, so a
 * URL in it can be a phishing link even though it can never be script
 * (React renders it as text; only http(s) matched). A URL becomes a link
 * only when it is https and its host is one Mantua sends people to; any
 * other URL is still shown, as plain text, so nothing is hidden.
 */

/** Hosts (and their subdomains) a chat link may open. */
export const LINKABLE_HOSTS = [
  "mantua.ai",
  "explorer.arc.io",
  "polymarket.com",
  "kalshi.com",
  "espn.com",
  "sportradar.com",
  "nflverse.com",
  "github.com",
] as const;

/** Venue cells link only to the venues themselves. */
export const VENUE_HOSTS = ["polymarket.com", "kalshi.com"] as const;

function hostMatches(host: string, allowed: readonly string[]): boolean {
  const h = host.toLowerCase();
  return allowed.some((a) => h === a || h.endsWith(`.${a}`));
}

/** The URL, normalized, if it may be a link under `allowed`; otherwise null. */
export function safeLink(raw: string, allowed: readonly string[] = LINKABLE_HOSTS): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null; // https://polymarket.com@evil.example
  if (!hostMatches(url.hostname, allowed)) return null;
  return url.href;
}
