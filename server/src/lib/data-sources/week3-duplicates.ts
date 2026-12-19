/**
 * The 13 NFL week 3 games (2026-09-18 to 09-21) stored twice: an ESPN row
 * and a Sportradar row with the same score, written before the
 * cross-provider matcher (R-012, #92, 2026-09-30) existed. Found by the
 * coverage report's duplicate list (runs 50420517637 and 50420736563).
 *
 * The owner approved removing the Sportradar copies on 2026-12-19, and
 * they were removed that day (workflow run 50426993342; confirmed by
 * coverage report run 50427087423: no duplicate games in any league). The
 * ESPN copies stay, and the copies' Base-era settlement reviews stay as
 * history. The one-off script and workflow were deleted afterwards (they
 * are in git history, PRs #512 and #517). This file is the record of what
 * was removed and of the checks every copy had to pass.
 */

/** Sportradar ids of the copies to remove, exactly as the report listed them. */
export const WEEK3_SPORTRADAR_IDS: readonly string[] = [
  "5a002979-ae8f-4c03-b8da-00c900d91a09", // BUF–DET 09-18
  "7eae8fde-7efb-4405-9c6e-d102bb36e19e", // ATL–CAR
  "a577db4b-b322-4c03-9805-96912e7117b3", // BAL–NO
  "476db992-4de1-45be-90e7-e9f4054938c4", // CHI–MIN
  "dc58b089-e434-4a86-910d-84edc2f93eb3", // HOU–CIN
  "2fe4a5e6-0991-40cf-b06a-0fa383d9c3f2", // NE–PIT
  "906234cb-5bb1-4b86-b80d-c663961589e2", // NYJ–GB
  "e349f19b-9e32-488e-a50b-5e3db1fee6b3", // TB–CLE
  "2d44a274-30af-452b-8bd8-bbd13925eb8a", // TEN–PHI
  "e8bdd0e2-59f5-417b-85df-d6cfb8589ca5", // LAC–LV
  "790a86e4-3269-472f-9cc0-83a46e505cf7", // ARI–SEA
  "81b3eb46-512e-46b5-b286-354ad1f8a005", // SF–MIA
  "be7674e4-8175-4cf7-82f7-074b6de1abf2", // KC–IND 09-21
];

export interface GameRow {
  id: string;
  provider: string;
  providerEventId: string;
  league: string;
  home: string | null;
  away: string | null;
  startsAt: Date;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
}

/** A column of another table that holds one of the copies' ids, and how often. */
export interface Reference {
  table: string;
  column: string;
  rows: number;
}

/** A settlement review (resolution_reviews) of a copy or of its ESPN twin. */
export interface ReviewRow {
  providerEventId: string;
  chainId: number;
  state: string;
  onHold: boolean;
}

/**
 * The one kind of reference the owner allowed to stay behind (2026-12-19):
 * a dormant review from the retired Base deployment. Settlement runs only
 * on Arc for games in the current feed, so nothing reads it.
 */
export const RETIRED_BASE_CHAIN_ID = 8453;

export interface RemovalCheck {
  ok: boolean;
  problems: string[];
  /** Sportradar copy → the ESPN row that stays. */
  pairs: { remove: GameRow; keep: GameRow }[];
}

/**
 * Every copy must be found exactly once, be a final NFL week 3 game, have
 * exactly one ESPN twin (same league, teams, start, final, same score),
 * and nothing else in the database may point at it. The one exception:
 * the copy's settlement reviews may stay as history when every one is a
 * VERIFIED review on the retired Base chain, not on hold, and its ESPN twin
 * has such a review of its own.
 */
export function checkRemoval(
  copies: readonly GameRow[],
  espnRows: readonly GameRow[],
  references: readonly Reference[],
  ids: readonly string[] = WEEK3_SPORTRADAR_IDS,
  reviews: readonly ReviewRow[] = [],
): RemovalCheck {
  const problems: string[] = [];
  const pairs: RemovalCheck["pairs"] = [];
  const weekStart = Date.parse("2026-09-18T00:00:00Z");
  const weekEnd = Date.parse("2026-09-23T00:00:00Z");
  for (const id of ids) {
    const found = copies.filter((c) => c.provider === "sportradar" && c.providerEventId === id);
    if (found.length !== 1) {
      problems.push(`${id}: found ${String(found.length)} rows, expected 1`);
      continue;
    }
    const c = found[0];
    const t = c.startsAt.getTime();
    if (c.league !== "nfl" || t < weekStart || t >= weekEnd || c.status !== "final")
      problems.push(`${id}: not a final NFL week 3 game`);
    const twins = espnRows.filter(
      (e) =>
        e.provider === "espn" &&
        e.league === c.league &&
        e.home === c.home &&
        e.away === c.away &&
        e.startsAt.getTime() === t &&
        e.status === "final" &&
        e.homeScore === c.homeScore &&
        e.awayScore === c.awayScore,
    );
    if (twins.length !== 1) {
      problems.push(`${id}: ${String(twins.length)} matching ESPN rows, expected 1`);
      continue;
    }
    pairs.push({ remove: c, keep: twins[0] });
  }
  if (copies.length !== ids.length)
    problems.push(`read ${String(copies.length)} copies, expected ${String(ids.length)}`);
  const dormant = (r: ReviewRow) =>
    r.chainId === RETIRED_BASE_CHAIN_ID && r.state === "VERIFIED" && !r.onHold;
  let allowedReviews = 0;
  for (const p of pairs) {
    const own = reviews.filter((r) => r.providerEventId === p.remove.providerEventId);
    if (own.length === 0) continue;
    const twin = reviews.filter((r) => r.providerEventId === p.keep.providerEventId);
    if (!own.every(dormant))
      problems.push(
        `${p.remove.providerEventId}: has a settlement review that is not a dormant Base one`,
      );
    else if (!twin.some(dormant))
      problems.push(`${p.remove.providerEventId}: its ESPN twin has no review of its own`);
    else allowedReviews += own.length;
  }
  for (const r of references) {
    const allowed =
      r.table === "resolution_reviews" && r.column === "provider_event_id" ? allowedReviews : 0;
    if (r.rows > allowed)
      problems.push(`${r.table}.${r.column} points at a copy (${String(r.rows)} rows)`);
  }
  return { ok: problems.length === 0, problems, pairs };
}
