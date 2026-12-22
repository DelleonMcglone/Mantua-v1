/**
 * Audit A-3 — the sportsbook line history of the schedule's games.
 *
 * Each sync pass hands the books it read for a game still to be played.
 * A book's opening line is stored once; its latest line is stored when it
 * differs from that book's last stored latest line. Nothing is ever
 * updated or deleted. The plan is pure (`planLineHistory`); the writer
 * reads each game's last rows and inserts the plan.
 */
import { createHash } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { eventLineHistory } from "../../db/schema/event-lines.ts";
import type { BookLine, BookPrices } from "./line.ts";

export interface LineRead {
  providerEventId: string;
  /** Unix seconds. */
  startsAt: number;
  books: readonly BookLine[];
}

export interface StoredLatest {
  startsAt: Date;
  providerEventId: string;
  book: string;
  kind: string;
  homeBps: number;
  drawBps: number | null;
  awayBps: number;
}

export type NewLineRow = typeof eventLineHistory.$inferInsert;

/** Shared with replay. Changing field order would invalidate stored hashes. */
export function lineContentHash(
  row: Pick<
    NewLineRow,
    | "provider"
    | "leagueSlug"
    | "providerEventId"
    | "book"
    | "kind"
    | "startsAt"
    | "homeBps"
    | "drawBps"
    | "awayBps"
  >,
) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        row.provider,
        row.leagueSlug,
        row.providerEventId,
        row.book,
        row.kind,
        row.startsAt.toISOString(),
        row.homeBps,
        row.drawBps ?? null,
        row.awayBps,
      ]),
    )
    .digest("hex");
}

const same = (a: BookPrices, b: StoredLatest) =>
  a.homeBps === b.homeBps && (a.drawBps ?? null) === b.drawBps && a.awayBps === b.awayBps;

/** The rows to append, given the last stored row of each (game, book, kind). */
export function planLineHistory(
  provider: string,
  leagueSlug: string,
  reads: readonly LineRead[],
  latest: readonly StoredLatest[],
  readAt: Date,
): NewLineRow[] {
  const last = new Map(latest.map((r) => [`${r.providerEventId}|${r.book}|${r.kind}`, r]));
  const out: NewLineRow[] = [];
  for (const g of reads) {
    for (const b of g.books) {
      const row = (kind: "open" | "current", p: BookPrices): NewLineRow => {
        const startsAt = new Date(g.startsAt * 1000);
        const contentHash = lineContentHash({
          provider,
          leagueSlug,
          providerEventId: g.providerEventId,
          book: b.book,
          kind,
          startsAt,
          ...p,
        });
        return {
          contentHash,
          provider,
          providerEventId: g.providerEventId,
          leagueSlug,
          book: b.book,
          kind,
          homeBps: p.homeBps,
          drawBps: p.drawBps ?? null,
          awayBps: p.awayBps,
          startsAt,
          readAt,
        };
      };
      if (b.open && !last.has(`${g.providerEventId}|${b.book}|open`)) out.push(row("open", b.open));
      const prev = last.get(`${g.providerEventId}|${b.book}|current`);
      if (
        b.current &&
        (!prev || prev.startsAt.getTime() !== g.startsAt * 1000 || !same(b.current, prev))
      )
        out.push(row("current", b.current));
    }
  }
  return out;
}

/** Append one league's pass to the history; the number of rows written. */
export async function recordLineHistory(
  db: Pick<DB, "selectDistinctOn" | "insert">,
  provider: string,
  leagueSlug: string,
  reads: readonly LineRead[],
  readAt: Date = new Date(),
): Promise<number> {
  const withBooks = reads.filter((r) => r.books.length > 0);
  if (withBooks.length === 0) return 0;
  const ids = withBooks.map((r) => r.providerEventId);
  const rows = await db
    .selectDistinctOn(
      [eventLineHistory.providerEventId, eventLineHistory.book, eventLineHistory.kind],
      {
        providerEventId: eventLineHistory.providerEventId,
        startsAt: eventLineHistory.startsAt,
        contentHash: eventLineHistory.contentHash,
        availableAt: eventLineHistory.availableAt,
        book: eventLineHistory.book,
        kind: eventLineHistory.kind,
        homeBps: eventLineHistory.homeBps,
        drawBps: eventLineHistory.drawBps,
        awayBps: eventLineHistory.awayBps,
      },
    )
    .from(eventLineHistory)
    .where(
      and(
        eq(eventLineHistory.provider, provider),
        eq(eventLineHistory.leagueSlug, leagueSlug),
        inArray(eventLineHistory.providerEventId, ids),
      ),
    )
    .orderBy(
      eventLineHistory.providerEventId,
      eventLineHistory.book,
      eventLineHistory.kind,
      desc(eventLineHistory.readAt),
      desc(eventLineHistory.id),
    );
  // A legacy opening remains unique. Re-observe an unchanged current line
  // once so it can be replayed from this read forward, never retroactively.
  const known = rows.filter(
    (r) => r.kind === "open" || (r.availableAt !== null && r.contentHash !== null),
  );
  const plan = planLineHistory(provider, leagueSlug, withBooks, known, readAt);
  if (plan.length === 0) return 0;
  // A concurrent pass can race on an opening line: the unique index keeps one.
  const inserted = await db
    .insert(eventLineHistory)
    .values(plan)
    .onConflictDoNothing()
    .returning({ id: eventLineHistory.id });
  return inserted.length;
}

export interface LineCoverage {
  games: number;
  /** Games whose opening line is stored. */
  withOpen: number;
  /** Mean number of books per game. */
  booksPerGame: number | null;
  /** Median hours between the last line read and the start. */
  medianLeadHours: number | null;
  /** The shortest and longest of those leads. */
  minLeadHours: number | null;
  maxLeadHours: number | null;
}

/** How early and how widely a league's lines were read (audit A-3). Pure. */
export function lineCoverage(
  rows: readonly {
    providerEventId: string;
    book: string;
    kind: string;
    readAt: Date;
    startsAt: Date;
  }[],
): LineCoverage {
  const games = new Map<
    string,
    { books: Set<string>; open: boolean; lastRead: number; start: number }
  >();
  for (const r of rows) {
    const g = games.get(r.providerEventId) ?? {
      books: new Set<string>(),
      open: false,
      lastRead: -Infinity,
      start: r.startsAt.getTime(),
    };
    g.books.add(r.book);
    if (r.kind === "open") g.open = true;
    if (r.kind === "current") g.lastRead = Math.max(g.lastRead, r.readAt.getTime());
    games.set(r.providerEventId, g);
  }
  const leads = [...games.values()]
    .filter((g) => Number.isFinite(g.lastRead))
    .map((g) => (g.start - g.lastRead) / 3_600_000)
    .sort((a, b) => a - b);
  const n = games.size;
  const books = [...games.values()].reduce((s, g) => s + g.books.size, 0);
  const median =
    leads.length === 0
      ? null
      : leads.length % 2 === 1
        ? leads[(leads.length - 1) / 2]
        : (leads[leads.length / 2 - 1] + leads[leads.length / 2]) / 2;
  return {
    games: n,
    withOpen: [...games.values()].filter((g) => g.open).length,
    booksPerGame: n === 0 ? null : books / n,
    medianLeadHours: median,
    minLeadHours: leads.at(0) ?? null,
    maxLeadHours: leads.at(-1) ?? null,
  };
}
