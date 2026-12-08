/**
 * The game snapshot, read back from the stored data (owner's report,
 * 2026-12-07). For each game it prints what every output now states: each
 * team's record and point differential, form, head-to-head, the line's
 * direction, the quarterbacks, the injury lists after the roster check and
 * every player the check dropped. It then tests the rules on that output
 * and exits non-zero when one is broken.
 *
 *   npm run snapshot:check -w @mantua/server -- [events=401873094,401873096] [live=1]
 *
 * `events` are provider event ids (default: the games named in the report).
 * `live=1` (the default) checks names against ESPN's current roster and
 * reads its depth chart; `live=0` uses the stored roster only.
 *
 * It only reads. Records, injuries and rosters are the current ones: a
 * finished game is rebuilt from today's tables, not from the tables as
 * they stood at its kickoff, so this is not a replay of what was shown.
 * In production it runs through `.github/workflows/snapshot-check.yml`,
 * on a read-only connection.
 */
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { analyzeMarket, makeSportsToolsDb } from "../lib/sports/agent-sports-tools.ts";
import { readProductionDepthChart } from "../lib/sports/espn-depth.ts";
import { readProductionRoster } from "../lib/sports/espn-roster.ts";
import {
  briefTextMismatches,
  compareFacts,
  factsOf,
  seasonKindOf,
  type GameSnapshot,
  type SnapshotWarning,
} from "../lib/sports/game-snapshot.ts";
import type { MatchupBrief } from "../lib/sports/matchup-brief.ts";

/** Dallas at Seattle, Carolina at Tampa Bay, Kansas City at the Rams, and
 *  the five late games of 2026-12-06. */
const REPORTED = "401873108,401873094,401873096,401873104,401873103,401873106,401873105,401873107";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function main(): Promise<number> {
  const ids = arg("events", REPORTED)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const live = arg("live", "1") !== "0";
  const dbx = makeSportsToolsDb(db);
  let broken = 0;
  for (const id of ids) {
    const event = await dbx.getEventByProviderEventId(id);
    if (!event) {
      console.log(JSON.stringify({ providerEventId: id, status: "not_found" }));
      broken += 1;
      continue;
    }
    const dropped: SnapshotWarning[] = [];
    // Two hours before kickoff for a game already played; now for one still to come.
    const now = new Date(Math.min(Date.now(), event.startsAt.getTime() - 2 * 3_600_000));
    const out = await analyzeMarket(dbx, { providerEventId: id, outcomeIndex: 0 }, now, undefined, {
      onValidationWarning: (w) => dropped.push(w),
      ...(live ? { depthChart: readProductionDepthChart, roster: readProductionRoster } : {}),
    });
    if (out["status"] !== "ok") {
      console.log(JSON.stringify({ providerEventId: id, status: out["status"], out }));
      broken += 1;
      continue;
    }
    const s = out["snapshot"] as GameSnapshot;
    const brief = out["brief"] as MatchupBrief;
    const problems: string[] = [];
    for (const t of [s.home, s.away]) {
      if (t.record && t.differential && t.differential.games !== t.record.games) {
        problems.push(
          `${t.name}: differential over ${String(t.differential.games)} games, record over ${String(t.record.games)}`,
        );
      }
      if (!t.record) problems.push(`${t.name}: no standings row for ${String(s.season)}`);
      if (t.injuryReport === "withheld") problems.push(`${t.name}: injury report withheld`);
    }
    // The stored rows of both teams: how many the season rule turned away.
    const teams = await dbx.listTeams();
    const stored = { preseason: 0, noSeasonType: 0, finals: 0 };
    for (const t of teams.filter((x) => x.id === event.homeTeamId || x.id === event.awayTeamId)) {
      for (const e of await dbx.listEventsForTeam(t, 200)) {
        if (e.status !== "final") continue;
        stored.finals += 1;
        if (e.seasonType === null || e.seasonType === undefined) stored.noSeasonType += 1;
        if (seasonKindOf(e, "nfl") === "preseason") stored.preseason += 1;
      }
    }
    const disagreements = [
      ...compareFacts(factsOf(s), brief.facts),
      ...briefTextMismatches(brief, s),
    ];
    for (const m of disagreements) problems.push(`brief and snapshot differ on ${m.field}`);
    broken += problems.length;
    console.log(
      JSON.stringify(
        {
          providerEventId: id,
          game: `${s.away.name} at ${s.home.name}`,
          kickoff: event.startsAt.toISOString(),
          seasonKind: s.seasonKind,
          snapshotId: s.id,
          rosterSource: [s.home.rosterSource, s.away.rosterSource],
          storedFinalsOfBothTeams: stored,
          teamStrength: brief.keyFactors.teamStrength.text,
          form: [s.home, s.away].map(
            (t) =>
              `${t.name}: ${t.form.map((g) => `${g.result} ${g.day} ${g.seasonKind}`).join(", ")}`,
          ),
          headToHead: brief.keyFactors.headToHead.text,
          preseasonMeetingsExcluded: s.headToHead?.preseasonExcluded ?? 0,
          lineMovement: brief.snapshot.lineMovement,
          quarterbacks: brief.keyFactors.quarterbacks.text,
          injuries: brief.keyFactors.injuries.text,
          injuriesShown: [s.home.injuries.length, s.away.injuries.length],
          droppedByRosterCheck: dropped.map((w) => w.detail),
          warnings: s.warnings.map((w) => w.detail),
          problems,
        },
        null,
        1,
      ),
    );
  }
  console.log(
    broken === 0
      ? `Snapshot check: ${String(ids.length)} games, no rule broken.`
      : `Snapshot check: ${String(broken)} problems across ${String(ids.length)} games.`,
  );
  return broken === 0 ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    console.error(errorText(err));
    process.exit(1);
  });
