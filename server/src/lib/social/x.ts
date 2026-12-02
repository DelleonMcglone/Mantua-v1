/**
 * Social posts — the X reader (X API v2 recent search, pay per use: each
 * post returned is billed, so one search asks for the minimum page and a
 * like floor keeps it to posts people rated). The owner buys the credits
 * and sets the bearer token; without it the source is "not connected".
 * Terms followed: text unmodified, author and handle shown and linked, the
 * post linked; nothing is stored.
 */

import { int, rec, str, type FetchImpl, type SocialPost, type SocialQuery } from "./types.ts";

export const X_SEARCH_URL = "https://api.x.com/2/tweets/search/recent";
/** The API's smallest page: ten posts, the most one search can bill. */
export const X_PAGE = 10;
/** Posts below this many likes are not "highly rated" and are not fetched. */
export const X_MIN_LIKES = 25;
const TIMEOUT_MS = 6_000;
/** Recent search reaches back seven days. */
const REACH_MS = 7 * 24 * 3_600_000 - 60_000;

/**
 * @param q the teams and the window
 * @param nowMs the time of the request (the API refuses an end time in the last 10 seconds)
 * @returns the search URL, or null when the window is empty
 */
export function xSearchUrl(q: SocialQuery, nowMs: number): string | null {
  const until = Math.min(q.untilMs, nowMs - 15_000);
  const since = Math.max(q.sinceMs, nowMs - REACH_MS);
  if (until <= since) return null;
  const [a, b] = q.nicknames;
  const params = new URLSearchParams({
    query: `"${a}" "${b}" lang:en -is:retweet -is:reply min_likes:${String(X_MIN_LIKES)}`,
    max_results: String(X_PAGE),
    sort_order: "relevancy",
    start_time: new Date(since).toISOString(),
    end_time: new Date(until).toISOString(),
    "tweet.fields": "public_metrics,created_at,author_id",
    expansions: "author_id",
    "user.fields": "username,name",
  });
  return `${X_SEARCH_URL}?${params.toString()}`;
}

/**
 * @param payload a recent-search response body
 * @returns its posts with their authors; posts whose author is missing are dropped
 */
export function parseXSearch(payload: unknown): SocialPost[] {
  const body = rec(payload);
  const users = new Map<string, { name: string; username: string }>();
  const included = rec(body?.["includes"])?.["users"];
  for (const u of Array.isArray(included) ? included : []) {
    const r = rec(u);
    const username = str(r?.["username"]);
    if (r && /^[A-Za-z0-9_]{1,15}$/.test(username))
      users.set(str(r["id"]), { name: str(r["name"]) || username, username });
  }
  const out: SocialPost[] = [];
  const data = body?.["data"];
  for (const raw of Array.isArray(data) ? data : []) {
    const p = rec(raw);
    const id = str(p?.["id"]);
    const user = users.get(str(p?.["author_id"]));
    const postedMs = Date.parse(str(p?.["created_at"]));
    if (!p || !/^\d{1,25}$/.test(id) || !user || !Number.isFinite(postedMs)) continue;
    const metrics = rec(p["public_metrics"]);
    out.push({
      source: "x",
      id,
      author: user.name,
      handle: `@${user.username}`,
      authorUrl: `https://x.com/${user.username}`,
      text: str(p["text"]),
      score: int(metrics?.["like_count"]),
      replies: int(metrics?.["reply_count"]),
      postedAt: new Date(postedMs).toISOString(),
      url: `https://x.com/${user.username}/status/${id}`,
    });
  }
  return out;
}

/**
 * @param q the teams and the window
 * @param bearer the app's bearer token
 * @returns the posts X returned for the game
 */
export async function searchX(
  q: SocialQuery,
  bearer: string,
  nowMs: number,
  fetchImpl: FetchImpl = fetch,
): Promise<SocialPost[]> {
  const url = xSearchUrl(q, nowMs);
  if (!url) return [];
  const res = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${bearer}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`X answered ${String(res.status)}`);
  const body: unknown = await res.json();
  return parseXSearch(body);
}
