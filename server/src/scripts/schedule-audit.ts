/**
 * Read-only audit of what the schedule pages serve (P44).
 *
 *   npm run schedule:audit -w @mantua/server
 *
 * Reads the public league list, each schedule league's games for the last
 * four days and the next three, and its standings, from the site named by
 * SCHEDULE_AUDIT_BASE (default: production), and prints one line a league.
 * Exits 1 when any league has a finding. Needs no secret, writes nothing.
 */
import {
  auditLeague,
  type AuditGame,
  type AuditLeague,
  type AuditStandings,
} from "../lib/schedule/audit.ts";

const BASE = (process.env["SCHEDULE_AUDIT_BASE"] ?? "https://mantua.ai").replace(/\/+$/, "");
const DAY_MS = 24 * 60 * 60 * 1000;

async function read(path: string): Promise<unknown> {
  const res = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${String(res.status)}`);
  return res.json();
}

const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10).replaceAll("-", "");

async function main(): Promise<void> {
  const now = Date.now();
  const leagues = (await read("/api/sports/leagues")) as
    | { leagues?: AuditLeague[] }
    | AuditLeague[];
  const list = (Array.isArray(leagues) ? leagues : (leagues.leagues ?? [])).filter(
    (l) => l.leagueId !== "nfl",
  );
  if (list.length === 0) throw new Error("the league list is empty");
  let faults = 0;
  for (const league of list) {
    const id = encodeURIComponent(league.leagueId);
    let findings: string[];
    let games = 0;
    try {
      const slate = (await read(
        `/api/sports/slate?league=${id}&dates=${day(now - 4 * DAY_MS)}-${day(now + 3 * DAY_MS)}`,
      )) as { leagues?: Record<string, { events?: AuditGame[] }> };
      const events = Object.values(slate.leagues ?? {}).flatMap((l) => l.events ?? []);
      games = events.length;
      const standings = (await read(`/api/sports/standings?league=${id}`)) as {
        standings?: AuditStandings;
      };
      findings = auditLeague(league, events, standings.standings ?? null, now);
    } catch (err) {
      findings = [`could not be read: ${err instanceof Error ? err.message : String(err)}`];
    }
    faults += findings.length;
    console.log(
      `${findings.length === 0 ? "ok  " : "FAIL"} ${league.leagueId.padEnd(11)} ${league.seasonStatus.padEnd(13)} ${String(games).padStart(4)} games${findings.map((f) => `\n       - ${f}`).join("")}`,
    );
  }
  console.log(
    faults === 0
      ? `\nNothing to report for ${String(list.length)} leagues at ${BASE}.`
      : `\n${String(faults)} finding(s) at ${BASE}.`,
  );
  process.exit(faults === 0 ? 0 : 1);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
});
