/**
 * Task 017 — the liquidity report: liquidity over time and around news
 * and large trades, the reliability of displayed depth, the slippage
 * validation of Task 016's estimates, and the week's liquidity slate.
 *
 *   npm run liquidity:report -w @mantua/server -- out=../liquidity-report [slate=1]
 *
 * Reads only; nothing is ordered. `slate=1` prints the slate and writes
 * nothing. Writes `liquidity-report.md` and `liquidity-report.json`. In
 * production it runs read-only through `.github/workflows/liquidity-report.yml`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import {
  aroundEvents,
  newsTimes,
  overTime,
  type LiquidityObs,
} from "../lib/liquidity/over-time.ts";
import { bookProfile } from "../lib/liquidity/profile.ts";
import { booksWithKickoff, LOOKBACK_MS, tradesOf } from "../lib/liquidity/read.ts";
import { LEVELS, venueReliability } from "../lib/liquidity/reliability-read.ts";
import { liquiditySlate } from "../lib/liquidity/slate.ts";
import { slippageValidation } from "../lib/liquidity/slippage.ts";
import { getConsensus } from "../lib/odds/read.ts";
import { FILL_HORIZON_MS, MIN_PRICE_PAIRS } from "../lib/uncertainty/constants.ts";
import { priceRiskAt } from "../lib/uncertainty/read.ts";

const VENUE = "polymarket";
const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const n = (x: number | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);

async function main(): Promise<void> {
  const now = Date.now();
  const from = now - LOOKBACK_MS;
  const series = await booksWithKickoff(db, VENUE, from, now);
  const consensus = new Map<string, number | null>();
  for (const g of new Set(series.map((s) => s.gameId)))
    consensus.set(g, Number((await getConsensus(db, g, new Date(now)))?.homeProb ?? NaN) || null);
  const obs: LiquidityObs[] = series.flatMap((s) =>
    s.books.map((b) => {
      const p = bookProfile(b.book);
      return {
        venue: VENUE,
        contractId: s.contractId,
        t: b.t,
        kickoff: s.kickoff,
        spread: p.spread,
        depth2c: p.ask.bands.find((x) => x.band === 0.02)?.contracts ?? 0,
        consensus: consensus.get(s.gameId) ?? null,
      };
    }),
  );
  const history = overTime(obs);
  const slate = await liquiditySlate(db, now, history);
  if (arg("slate", "0") === "1") {
    for (const r of slate.rows)
      console.log(
        `${r.contractId.slice(0, 14)}… ${r.label} (${r.evLabel}): conservative capacity ${n(r.conservativeCapacity)}, net EV there ${n(r.netEvAtCapacity?.net)} [${n(r.netEvAtCapacity?.low)}, ${n(r.netEvAtCapacity?.high)}]${r.label === "not tradeable" ? ` — ${r.reasons.join(", ")}` : ""}`,
      );
    return;
  }
  const trades = await tradesOf(db, VENUE, from, now);
  const sizes = [...trades.values()]
    .flat()
    .map((t) => t.size)
    .sort((a, b) => a - b);
  const large = sizes.at(Math.floor(sizes.length * 0.9)) ?? Infinity;
  const news = series.flatMap((s) => {
    const mine = obs.filter((o) => o.contractId === s.contractId);
    const events = [
      ...newsTimes(s.kickoff),
      ...(trades.get(s.contractId) ?? [])
        .filter((t) => t.size >= large)
        .map((t) => ({ kind: "large trade (top 10% by size)", t: t.t })),
    ];
    return aroundEvents(mine, events).map((r) => ({ contractId: s.contractId, ...r }));
  });
  const reliability = await venueReliability(db, VENUE, now);
  const risk = await priceRiskAt(db, VENUE, now);
  const slippage = slippageValidation(VENUE, series, FILL_HORIZON_MS, (b) =>
    risk && risk[b].pairs >= MIN_PRICE_PAIRS
      ? { expected: Math.max(risk[b].mean, 0), sd: risk[b].sd }
      : null,
  );
  const kinds = [...new Set(news.map((x) => x.kind))];
  const pooled = kinds.map((kind) => {
    const xs = news.filter((x) => x.kind === kind && x.before.n > 0 && x.after.n > 0);
    const med = (f: (x: (typeof xs)[number]) => number | null) =>
      xs
        .map(f)
        .filter((v): v is number => v !== null)
        .sort((a, b) => a - b)
        .at(Math.floor(xs.length / 2)) ?? null;
    return {
      kind,
      contracts: xs.length,
      depthBefore: med((x) => x.before.medianDepth2c),
      depthAfter: med((x) => x.after.medianDepth2c),
      spreadBefore: med((x) => x.before.medianSpread),
      spreadAfter: med((x) => x.after.medianSpread),
    };
  });
  const out = arg("out", "../liquidity-report");
  const md = [
    `# Liquidity report — ${new Date(now).toISOString()}`,
    "",
    `${VENUE}, stored books of the last 7 days (${String(obs.length)} books on ${String(series.length)} contracts). Read-only analysis; nothing is ordered.`,
    "",
    "## Liquidity by time before kickoff",
    "",
    history.length
      ? "| Game type | Time before kickoff | Books | Median spread | Median ask depth within 2¢ |\n| --- | --- | --- | --- | --- |"
      : "No stored books yet.",
    ...history.map(
      (h) =>
        `| ${h.gameType} | ${h.bucket} | ${String(h.n)} | ${n(h.medianSpread)} | ${n(h.medianDepth2c)} |`,
    ),
    "",
    "## Around news and large trades (the hour before against the hour after; median across contracts)",
    "",
    pooled.some((p) => p.contracts > 0)
      ? "| Event | Contracts | Depth before | Depth after | Spread before | Spread after |\n| --- | --- | --- | --- | --- | --- |"
      : "No contract has stored books on both sides of an event yet.",
    ...pooled
      .filter((p) => p.contracts > 0)
      .map(
        (p) =>
          `| ${p.kind} | ${String(p.contracts)} | ${n(p.depthBefore)} | ${n(p.depthAfter)} | ${n(p.spreadBefore)} | ${n(p.spreadAfter)} |`,
      ),
    "",
    "## Reliability of displayed depth",
    "",
    "By the liquidity level of the book each event happened on (spread ≤ 1¢ tight, ≤ 3¢ medium, wider wide). A book is judged by its own level. After a buy the price often moves and depth re-forms at the new best price, so the refill share reads the best ask wherever it then is, and the price move is shown beside it.",
    "",
    "| Level | New depth gone 30 s later, no buy (fragile share) | Appearances | Best-ask size 5 min after a buy ÷ before (refill share) | Taken depth back at the old price | Lasting price move | Buys that took ask depth | Buys that left the best ask below 80% | Median time to return and stay |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...[
      ...LEVELS.map((l) => [l, reliability.byLevel[l]] as const),
      ["all levels", reliability] as const,
    ].map(
      ([name, r]) =>
        `| ${name} | ${n(r.fragileShare)} | ${String(r.appearances)} | ${n(r.refillShare)} | ${n(r.samePriceRefillShare)} | ${n(r.medianPriceMove)} | ${String(r.refillEvents)} | ${String(r.dentedEvents)} | ${r.medianRecoveryMs === null ? "—" : `${String(Math.round(r.medianRecoveryMs / 1000))} s`} |`,
    ),
    "",
    `- Depth pulled within 5 s before a trade (all levels): ${n(reliability.pulledBeforeTrade)}.`,
    "- A measure shown as — has fewer than 30 events and is unmeasured: depth at that level counts at half and no contract there is labelled deep.",
    "",
    "## Slippage validation (Task 016's estimates against the later stored book)",
    "",
    slippage.note
      ? `${slippage.note.charAt(0).toUpperCase()}${slippage.note.slice(1)}: not measured, and not evidence either way.`
      : "| Time before kickoff | Liquidity | Size | n | Bias | Mean abs. error |\n| --- | --- | --- | --- | --- | --- |",
    ...slippage.byTime.flatMap((t) =>
      t.groups.map(
        (g) =>
          `| ${t.timeToKickoff} | ${g.liquidity} | ${String(g.size)} | ${String(g.n)} | ${String(g.bias)} | ${String(g.meanAbsError)} |`,
      ),
    ),
    "",
    `**Fixes logged for Task 016:** ${slippage.fixesFor016.length ? "" : "none."}`,
    ...slippage.fixesFor016.map((f) => `- ${f}`),
    "",
    "## The week's liquidity slate",
    "",
    `${String(slate.games)} games, ${String(slate.contracts)} mapped winner contracts (${String(slate.awaitingReview)} more awaiting mapping review).`,
    "",
    slate.rows.length
      ? "| Contract | Liquidity | EV label | Conservative capacity | Net EV there (95% interval) | Why |\n| --- | --- | --- | --- | --- | --- |"
      : "",
    ...slate.rows.map(
      (r) =>
        `| ${r.contractId.slice(0, 14)}… | ${r.label} | ${r.evLabel} | ${n(r.conservativeCapacity)} | ${r.netEvAtCapacity ? `${String(r.netEvAtCapacity.net)} (${String(r.netEvAtCapacity.low)} to ${String(r.netEvAtCapacity.high)})` : "—"} | ${[...r.reasons, ...(r.notEvaluable ? [r.notEvaluable] : [])].join("; ")} |`,
    ),
    "",
  ];
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "liquidity-report.md"), md.join("\n"));
  writeFileSync(
    join(out, "liquidity-report.json"),
    `${JSON.stringify({ generatedAt: new Date(now).toISOString(), history, news: pooled, reliability, slippage, slate }, null, 2)}\n`,
  );
  console.log(
    JSON.stringify({
      books: obs.length,
      contracts: series.length,
      slate: slate.rows.length,
      fixesFor016: slippage.fixesFor016.length,
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
