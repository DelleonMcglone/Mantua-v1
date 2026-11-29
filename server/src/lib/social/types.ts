/**
 * Social posts in the analysis (owner, 2026-11-29) — the shared shapes.
 * A post is quoted exactly as its author wrote it, with a link back: both
 * services' terms require the text unmodified, the author named and the
 * original linked.
 */

export type SocialSource = "x" | "reddit";

export interface SocialPost {
  source: SocialSource;
  id: string;
  /** Display name on X; the username on Reddit. */
  author: string;
  /** `@handle` on X, `u/name` on Reddit. */
  handle: string;
  authorUrl: string;
  /** The post's own words, unmodified (a Reddit post's title). */
  text: string;
  /** Likes on X, score (upvotes minus downvotes) on Reddit. */
  score: number;
  replies: number;
  postedAt: string;
  /** The original post. */
  url: string;
}

export interface SourceResult {
  status: "ok" | "not_connected" | "failed";
  posts: SocialPost[];
  /** Why there are none, when the status is not ok. */
  note: string | null;
}

/** The two teams' short names ("Bills", "Dolphins") and the search window. */
export interface SocialQuery {
  nicknames: readonly [string, string];
  /** Only posts published in [sinceMs, untilMs] count. */
  sinceMs: number;
  untilMs: number;
}

export type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

export const rec = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
export const str = (v: unknown): string => (typeof v === "string" ? v : "");
export const int = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : 0;
