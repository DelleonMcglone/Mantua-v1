/**
 * Social posts in the analysis — the wire shape of `mantua_social_posts`
 * and the pure helpers its card uses. A post's text is shown exactly as
 * written and every link is checked against the source's own host, so a
 * hostile payload cannot put another destination behind "View on X".
 */

export interface SocialPost {
  source: "x" | "reddit";
  id: string;
  author: string;
  handle: string;
  authorUrl: string;
  text: string;
  score: number;
  replies: number;
  postedAt: string;
  url: string;
}

export interface SocialSourceResult {
  status: "ok" | "not_connected" | "failed";
  posts: SocialPost[];
  note: string | null;
}

export interface SocialPostsResult {
  status: string;
  matchup?: string;
  kickoffEastern?: string;
  cutoff?: string;
  x?: SocialSourceResult;
  reddit?: SocialSourceResult;
  note?: string | null;
}

const HOSTS: Record<SocialPost["source"], string> = {
  x: "https://x.com/",
  reddit: "https://www.reddit.com/",
};

export const SOURCE_NAME: Record<SocialPost["source"], string> = { x: "X", reddit: "Reddit" };

/**
 * @param post a post from the tool result
 * @param url one of its links
 * @returns the link when it points at the post's own service, else null
 */
export function safeSocialUrl(post: Pick<SocialPost, "source">, url: string): string | null {
  return url.startsWith(HOSTS[post.source]) ? url : null;
}

/**
 * @param result the tool result
 * @returns every post that can be shown: a known source, its own words and a safe link
 */
export function shownPosts(result: SocialPostsResult): SocialPost[] {
  if (result.status !== "ok") return [];
  return [...(result.x?.posts ?? []), ...(result.reddit?.posts ?? [])].filter(
    (p) => p.text.trim() !== "" && safeSocialUrl(p, p.url) !== null,
  );
}

/** "1.2K" for 1,234; whole numbers below a thousand. */
export function compactCount(n: number): string {
  if (n < 1000) return String(Math.max(0, Math.round(n)));
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}K`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** "Nov 29, 1:05 PM" in the viewer's own zone; empty for an unreadable time. */
export function postedLabel(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
