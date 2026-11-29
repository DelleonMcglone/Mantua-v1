/**
 * Social posts — the Reddit reader (Data API over OAuth, app-only token,
 * r/nfl search sorted by top). Reddit requires its written approval before
 * a commercial app reads the API, so this source stays "not connected"
 * until the owner has that approval and sets the client id, secret and the
 * User-Agent Reddit assigns. Terms followed: the title unmodified, the
 * username cited, the post linked; nothing is stored.
 */

import { int, rec, str, type FetchImpl, type SocialPost, type SocialQuery } from "./types.ts";

export const REDDIT_TOKEN_URL = "https://www.reddit.com/api/v1/access_token";
export const REDDIT_SEARCH_URL = "https://oauth.reddit.com/r/nfl/search";
const TIMEOUT_MS = 6_000;

export interface RedditCredentials {
  clientId: string;
  clientSecret: string;
  userAgent: string;
}

/**
 * @param q the teams and the window
 * @returns the search URL: the week's top posts in r/nfl naming both teams
 */
export function redditSearchUrl(q: SocialQuery): string {
  const params = new URLSearchParams({
    q: `${q.nicknames[0]} ${q.nicknames[1]}`,
    restrict_sr: "1",
    sort: "top",
    t: "week",
    limit: "25",
    raw_json: "1",
  });
  return `${REDDIT_SEARCH_URL}?${params.toString()}`;
}

/**
 * @param payload a search listing
 * @param q the window the posts must fall in
 * @returns the posts published inside the window
 */
export function parseRedditSearch(payload: unknown, q: SocialQuery): SocialPost[] {
  const children = rec(rec(payload)?.["data"])?.["children"];
  const out: SocialPost[] = [];
  for (const raw of Array.isArray(children) ? children : []) {
    const p = rec(rec(raw)?.["data"]);
    const id = str(p?.["id"]);
    const author = str(p?.["author"]);
    const permalink = str(p?.["permalink"]);
    const created = p?.["created_utc"];
    if (!p || !/^[a-z0-9]{1,12}$/.test(id) || !/^[A-Za-z0-9_-]{1,32}$/.test(author)) continue;
    if (typeof created !== "number" || !/^\/r\/[A-Za-z0-9_]+\/comments\//.test(permalink)) continue;
    const postedMs = created * 1000;
    if (postedMs < q.sinceMs || postedMs > q.untilMs) continue;
    out.push({
      source: "reddit",
      id,
      author,
      handle: `u/${author}`,
      authorUrl: `https://www.reddit.com/user/${author}`,
      text: str(p["title"]),
      score: int(p["score"]),
      replies: int(p["num_comments"]),
      postedAt: new Date(postedMs).toISOString(),
      url: `https://www.reddit.com${encodeURI(permalink)}`,
    });
  }
  return out;
}

async function appToken(c: RedditCredentials, fetchImpl: FetchImpl): Promise<string> {
  const res = await fetchImpl(REDDIT_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": c.userAgent,
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Reddit token request answered ${String(res.status)}`);
  const body: unknown = await res.json();
  const token = str(rec(body)?.["access_token"]);
  if (token === "") throw new Error("Reddit gave no access token");
  return token;
}

/**
 * @param q the teams and the window
 * @param c the app's Reddit credentials
 * @returns the week's top r/nfl posts about the game, inside the window
 */
export async function searchReddit(
  q: SocialQuery,
  c: RedditCredentials,
  fetchImpl: FetchImpl = fetch,
): Promise<SocialPost[]> {
  const token = await appToken(c, fetchImpl);
  const res = await fetchImpl(redditSearchUrl(q), {
    headers: { Authorization: `Bearer ${token}`, "User-Agent": c.userAgent },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Reddit answered ${String(res.status)}`);
  const body: unknown = await res.json();
  return parseRedditSearch(body, q);
}
