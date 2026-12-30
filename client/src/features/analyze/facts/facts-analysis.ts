/**
 * The analysis reads as facts: a team's season, one game on each platform,
 * the gaps between Mantua's estimate and a price, Mantua's forecast record,
 * and the read of a game in a league Mantua has no model for. Every
 * probability says whose it is, and a gap is only ever called a gap. Pure.
 */
import { arr, count, fraction, num, rec, str, type Rec } from "../../visualizations/guards.ts";
import { calibrationAdapter, brierVerdict } from "../../visualizations/adapter-calibration.ts";
import {
  card,
  DASH,
  pairs,
  rowsOf,
  table,
  type ColumnSpec,
  type FactAdapter,
  type FactTable,
} from "./fact-card.ts";
import {
  chance,
  counted,
  easternDay,
  easternTime,
  kickoff,
  score,
  signed,
  statusWords,
  teamCode,
  text,
  winLoss,
} from "./fact-words.ts";

const parts = (...xs: (string | null)[]): string | null =>
  xs.filter((x) => x !== null).join(", ") || null;
const games = (v: unknown): string | null => {
  const n = count(v);
  return n === null ? null : counted(n, "game");
};
const fixed = (v: unknown, decimals: number): string | null => num(v)?.toFixed(decimals) ?? null;
const share = (v: unknown): string | null => {
  const f = fraction(v);
  return f === null ? null : `${(f * 100).toFixed(0)}%`;
};

// ── the season ──────────────────────────────────────────────────────────────

type Measure = readonly [label: string, read: (side: Rec) => string | null];
const at = (side: Rec, ...path: string[]): Rec | null =>
  path.reduce<Rec | null>((v, key) => rec(v?.[key]), side);
const margin = (v: unknown): string | null => {
  const n = num(v);
  return n === null ? null : signed(n, 1);
};
const brier = (line: Rec | null): string | null => {
  const mantua = fixed(line?.["agentBrier"], 3);
  const reference = fixed(line?.["referenceBrier"], 3);
  return mantua === null || reference === null
    ? null
    : parts(
        `Mantua ${mantua}`,
        `reference price ${reference}`,
        games(line?.["games"]),
        noise(line?.["label"]),
      );
};
/** The tool's reading against chance, with Mantua named as the reader knows it. */
const noise = (v: unknown): string | null => text(v)?.replace(/^agent /, "Mantua ") ?? null;

const MEASURES: readonly Measure[] = [
  ["Record", (s) => winLoss(at(s, "trends", "record"))],
  [
    "Playoff record",
    (s) => {
      const r = winLoss(at(s, "trends", "playoffRecord"));
      return r === "0-0" ? null : r;
    },
  ],
  [
    "Seed",
    (s) => {
      const seed = count(at(s, "seed")?.["seed"]);
      return seed === null
        ? null
        : `${text(at(s, "seed")?.["conference"]) ?? ""} ${String(seed)}`.trim();
    },
  ],
  [
    "Wins against the closing prices",
    (s) => {
      const m = at(s, "vsMarket", "moneyline");
      const won = num(m?.["actualWins"]);
      const expected = fixed(m?.["expectedWins"], 1);
      return won === null || expected === null || !count(m?.["games"])
        ? null
        : parts(
            `${String(won)} won, ${expected} expected`,
            games(m?.["games"]),
            noise(m?.["label"]),
          );
    },
  ],
  [
    "Closing spread covered",
    (s) => {
      const m = at(s, "vsMarket", "spread");
      const yes = count(m?.["covers"]);
      const no = count(m?.["nonCovers"]);
      const pushes = count(m?.["pushes"]) ?? 0;
      return yes === null || no === null || yes + no + pushes === 0
        ? null
        : parts(
            `${String(yes)} of ${String(yes + no)}`,
            pushes > 0 ? `${String(pushes)} level with the spread` : null,
            noise(m?.["label"]),
          );
    },
  ],
  [
    "Turnover margin a game",
    (s) => {
      const t = at(s, "trends", "turnovers");
      const m = margin(t?.["marginPerGame"]);
      return m === null ? null : parts(m, games(t?.["games"]));
    },
  ],
  [
    "Games decided by 8 or fewer",
    (s) =>
      count(at(s, "trends", "closeGames")?.["games"])
        ? winLoss(at(s, "trends", "closeGames"))
        : null,
  ],
  [
    "Average margin, latest games",
    (s) => {
      const f = at(s, "trends", "recentForm");
      const m = margin(f?.["avgMargin"]);
      const before = margin(f?.["earlierAvgMargin"]);
      return m === null
        ? null
        : parts(
            m,
            games(f?.["games"]),
            before === null ? null : `${before} before`,
            noise(f?.["label"]),
          );
    },
  ],
  [
    "Against winning teams",
    (s) => {
      const v = at(s, "trends", "vsWinningTeams");
      return count(v?.["games"])
        ? parts(winLoss(v), prefixed("average margin", margin(v?.["avgMargin"])))
        : null;
    },
  ],
  [
    "Average points by quarter",
    (s) => {
      const q = at(s, "trends", "quarters");
      const list = (key: string) => arr(q?.[key]).flatMap((x) => fixed(x, 1) ?? []);
      const own = list("pointsFor");
      const other = list("pointsAgainst");
      return !count(q?.["games"]) || own.length !== 4 || other.length !== 4
        ? null
        : `scored ${own.join(" / ")}, allowed ${other.join(" / ")}, ${games(q?.["games"]) ?? ""}`;
    },
  ],
  ["Mantua's Brier score (lower is better)", (s) => brier(at(s, "track"))],
];
const prefixed = (word: string, v: string | null): string | null =>
  v === null ? null : `${word} ${v}`;

/** The playoff picture: the feed's own seeds, one table per conference. */
function seeds(picture: Rec | null): FactTable[] {
  const conferences = rec(picture?.["conferences"]);
  return ["AFC", "NFC"].flatMap((name) =>
    table<Rec>(
      `${name} seeds`,
      [
        { label: "Team", cell: (r) => teamCode(r["teamKey"]) },
        { label: "Seed", numeric: true, cell: (r) => count(r["seed"])?.toString() ?? null },
        { label: "Record", numeric: true, cell: (r) => winLoss(r["record"]) },
        { label: "Division", cell: (r) => text(r["division"]) },
        {
          label: "In a playoff place",
          cell: (r) => (r["inPlayoffPosition"] === true ? "Yes" : "No"),
        },
        {
          label: "Games left",
          numeric: true,
          cell: (r) => count(rec(r["remaining"])?.["games"])?.toString() ?? null,
        },
        {
          label: "Win rate of teams left to play",
          numeric: true,
          cell: (r) => share(rec(r["remaining"])?.["opponentsWinRate"]),
        },
        {
          label: "Against playoff teams",
          numeric: true,
          cell: (r) => winLoss(r["vsPlayoffTeams"]),
        },
      ],
      rowsOf(conferences?.[name], (r) => (teamCode(r["teamKey"]) === null ? null : r)) ?? [],
      { collapsed: true },
    ),
  );
}

/** `mantua_season_analysis` → each team's season, the seeds and Mantua's own record. */
export const seasonAnalysis: FactAdapter = (data) => {
  const team = rec(data["team"]);
  const opponent = rec(data["opponent"]);
  const name = text(team?.["name"]);
  const other = text(opponent?.["name"]);
  if (team === null || name === null) return null;
  const rows = MEASURES.map(([label, read]) => ({
    label,
    a: read(team),
    b: opponent === null ? null : read(opponent),
  })).filter((r) => r.a !== null || r.b !== null);
  const columns: ColumnSpec<(typeof rows)[number]>[] = [
    { label: "Measure", cell: (r) => r.label },
    { label: name, cell: (r) => r.a, always: true },
    ...(other === null
      ? []
      : [{ label: other, cell: (r: (typeof rows)[number]) => r.b, always: true }]),
  ];
  const picture = rec(data["playoffs"]);
  const track = rec(data["track"]);
  const season = count(data["season"]);
  const seedsAt = easternDay(picture?.["asOf"]);
  return card(
    `${other === null ? name : `${name} and ${other}`}: ${season === null ? "this" : String(season)} season`,
    {
      facts:
        count(data["finishedGames"]) === 0
          ? ["No finished games of this season are on record."]
          : [],
      pairs: pairs([
        ["Finished games on record, all teams", count(data["finishedGames"])?.toString() ?? null],
        ["Mantua's record this season, Brier score", brier(rec(track?.["overall"]))],
      ]),
      tables: [
        ...table("Season so far", columns, rows),
        ...seeds(picture),
        ...table<Rec>(
          "Mantua's estimate against the reference price, by favourite",
          [
            { label: "Favourite's chance", cell: (r) => text(r["band"]) },
            { label: "Games", numeric: true, cell: (r) => count(r["games"])?.toString() ?? null },
            { label: "Mantua's average", numeric: true, cell: (r) => share(r["agentMean"]) },
            { label: "Price's average", numeric: true, cell: (r) => share(r["referenceMean"]) },
            { label: "Favourite won", numeric: true, cell: (r) => share(r["winRate"]) },
          ],
          rowsOf(track?.["byBand"], (r) => (text(r["band"]) === null ? null : r)) ?? [],
          { collapsed: true },
        ),
      ],
      notes: [
        "Past games, not a forecast. “Too few to judge” and “within the noise” mean the games cannot be told apart from luck.",
        seedsAt === null ? null : `Seeds from the official standings of ${seedsAt}.`,
        picture?.["available"] === false
          ? "No official standings are stored for this season."
          : null,
      ],
    },
  );
};

// ── where a game trades ─────────────────────────────────────────────────────

const usd = (v: unknown, digits = 2): string | null => {
  const n = num(v);
  return n === null
    ? null
    : `$${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

/** What the stake costs, fees included, or why it could not be worked out. */
function costOf(v: unknown): string | null {
  const c = rec(v);
  if (c === null) return null;
  const total = usd(c["totalUsd"]);
  const each = num(c["effectivePrice"]);
  if (c["available"] !== true || total === null)
    return prefixed("Not available:", text(c["reason"]));
  return parts(
    total,
    prefixed("of which fees", usd(c["feeUsd"])),
    each === null ? null : `${(each * 100).toFixed(1)}¢ a contract`,
  );
}

function feeOf(v: unknown): string | null {
  const f = rec(v);
  const rule = text(f?.["rule"]);
  return rule === null
    ? null
    : `${rule}${f?.["ratesConfirmed"] === false ? " (rates not confirmed first-hand)" : ""}`;
}

function volumeOf(v: unknown): string | null {
  const x = rec(v);
  const n = num(x?.["value"]);
  if (n === null) return null;
  const amount = x?.["unit"] === "usd" ? usd(n, 0) : `${n.toLocaleString("en-US")} contracts`;
  return parts(amount, text(x?.["window"]));
}

const platformColumns = (stake: string): ColumnSpec<Rec>[] => [
  { label: "Platform", cell: (m) => text(m["label"]) },
  {
    label: "Price",
    cell: (m) =>
      m["status"] === "no_market"
        ? "No market found"
        : m["status"] === "ok"
          ? (chance(m["priceBps"]) ?? "Not available")
          : "Not available",
  },
  { label: "Kind of price", cell: (m) => text(m["priceBasis"]) },
  {
    label: "Bid / ask",
    cell: (m) => {
      const bid = chance(m["bidBps"]);
      const ask = chance(m["askBps"]);
      return bid === null && ask === null ? null : `${bid ?? DASH} / ${ask ?? DASH}`;
    },
  },
  { label: `Cost for a ${stake} stake`, cell: (m) => costOf(m["cost"]) },
  { label: "Fee rule", cell: (m) => feeOf(m["fee"]) },
  { label: "Liquidity", numeric: true, cell: (m) => usd(m["liquidityUsd"], 0) },
  { label: "Volume", cell: (m) => volumeOf(m["volume"]) },
  { label: "Price time", cell: (m) => easternTime(m["priceAsOf"]) },
];

/** `mantua_compare_platforms` → the same side on every platform, with what it costs. */
export const platforms: FactAdapter = (data) => {
  const results = rowsOf(data["results"], (g) => {
    const matchup = text(g["matchup"]);
    const team = text(g["team"]);
    const rows = rowsOf(g["platforms"], (m) => (text(m["label"]) === null ? null : m));
    return matchup === null || team === null || rows === null ? null : { g, matchup, team, rows };
  });
  if (results === null) return null;
  const stake = usd(data["stakeUsd"], 0) ?? "set";
  const history = rec(data["history"]);
  const cents = (v: unknown): string | null => {
    const p = fraction(v);
    return p === null ? null : `${(p * 100).toFixed(1)}%`;
  };
  return card("Prices and costs by platform", {
    facts:
      results.length === 0
        ? ["No upcoming game matches that search."]
        : results.map(
            ({ g, matchup, team }) =>
              `${matchup}, ${kickoff(g["kickoffEastern"]) ?? "start not known"}: every price is for ${team === "Draw" ? "the draw" : `${team} to win`}.`,
          ),
    tables: [
      ...results.flatMap(({ matchup, team, rows }) =>
        table(`${matchup}: ${team}`, platformColumns(stake), rows),
      ),
      ...table<Rec>(
        `Price history: ${text(history?.["team"]) ?? "this side"}`,
        [
          { label: "Platform", cell: (s) => text(s["label"]) ?? statusWords(s["platform"]) },
          { label: "First", numeric: true, cell: (s) => cents(s["firstPrice"]) },
          { label: "Latest", numeric: true, cell: (s) => cents(s["lastPrice"]) },
          { label: "Low", numeric: true, cell: (s) => cents(s["low"]) },
          { label: "High", numeric: true, cell: (s) => cents(s["high"]) },
          { label: "From", cell: (s) => easternTime(s["from"]) },
          { label: "To", cell: (s) => easternTime(s["to"]) },
          {
            label: "State",
            cell: (s) =>
              s["status"] === "ok"
                ? null
                : s["status"] === "no_market"
                  ? "No market"
                  : "Not available",
          },
        ],
        rowsOf(history?.["series"], (s) => s) ?? [],
        { collapsed: true },
      ),
    ],
    notes: [
      "These are places to trade and what each costs, not a recommendation. Mantua places no orders on other platforms.",
      prefixed("Checked", easternTime(data["checkedAt"])),
    ],
  });
};

// ── gaps and the record ─────────────────────────────────────────────────────

const REFERENCE: Readonly<Partial<Record<string, string>>> = {
  pool: "Mantua market price",
  book: "Sportsbook line, vig removed",
};
const PHASE: Readonly<Partial<Record<string, string>>> = {
  pregame: "Before the game",
  live: "In play",
  final: "Final",
  postponed: "Postponed",
};

/** `mantua_probability_gaps` → both numbers behind each gap. */
export const probabilityGaps: FactAdapter = (data) => {
  const rows = rowsOf(data["gaps"], (g) =>
    text(g["game"]) === null || text(g["outcome"]) === null || num(g["gapPoints"]) === null
      ? null
      : g,
  );
  if (rows === null) return null;
  const hours = count(data["windowHours"]);
  const scanned = count(data["scanned"]);
  const unpriced = count(data["unpriced"]) ?? 0;
  return card("Mantua's estimate against the price", {
    facts:
      rows.length === 0
        ? [
            `No game${hours === null ? "" : ` in the next ${String(hours)} hours`} has a price to compare.`,
          ]
        : [],
    tables: [
      ...table<Rec>(
        "Largest gaps first",
        [
          { label: "Game", cell: (g) => text(g["game"]) },
          { label: "Side", cell: (g) => text(g["outcome"]) },
          {
            label: "Mantua's estimate",
            numeric: true,
            cell: (g) =>
              parts(
                chance(g["mantuaProbabilityBps"]),
                g["mantuaSource"] === "market consensus" ? "from the market, not a model" : null,
              ),
          },
          { label: "Price", numeric: true, cell: (g) => chance(g["marketProbabilityBps"]) },
          { label: "Price is", cell: (g) => REFERENCE[str(g["reference"]) ?? ""] ?? null },
          {
            label: "Gap, points",
            numeric: true,
            cell: (g) => signed(num(g["gapPoints"]) ?? 0, 1),
          },
          { label: "Confidence", cell: (g) => statusWords(g["confidence"]) },
          { label: "When", cell: (g) => PHASE[str(g["phase"]) ?? ""] ?? null },
        ],
        rows,
      ),
      ...table<Rec>(
        "What the estimates rest on",
        [
          { label: "Side", cell: (g) => text(g["outcome"]) },
          {
            label: "Reasons",
            cell: (g) =>
              arr(g["drivers"])
                .flatMap((d) => text(d) ?? [])
                .join("; ") || null,
          },
        ],
        rows.filter((g) => arr(g["drivers"]).some((d) => text(d) !== null)),
        { collapsed: true },
      ),
    ],
    notes: [
      rows.length > 0
        ? "The gap is Mantua's estimate minus the price. A wide gap is a question to research, not a sign that the price is wrong."
        : null,
      scanned === null
        ? null
        : `${counted(scanned, "game")} checked${unpriced > 0 ? `, ${String(unpriced)} without a price` : ""}.`,
    ],
  });
};

/** `mantua_forecast_calibration` → the chart's own table, where no chart is drawn. */
export const forecastRecord: FactAdapter = (data, { charted }) => {
  if (charted) return "covered";
  const viz = calibrationAdapter(data, { steps: [] }).at(0);
  if (viz?.kind !== "calibration") return null;
  const s = viz.scores;
  return card("Mantua's forecast record", {
    pairs: pairs([
      ["Settled games", String(viz.games)],
      [
        `Brier score${s === null ? "" : ` on ${counted(s.n, "game")}`} (lower is better)`,
        s === null
          ? null
          : `Mantua ${s.mantuaBrier.toFixed(3)}, reference price ${s.referenceBrier.toFixed(3)}`,
      ],
    ]),
    tables: table(
      "Predicted against what happened",
      [
        { label: "Forecast", cell: (b) => `${String(b.fromBps / 100)}–${String(b.toBps / 100)}%` },
        { label: "Games", numeric: true, cell: (b) => String(b.count) },
        { label: "Predicted", numeric: true, cell: (b) => chance(b.meanPredictedBps) },
        { label: "Happened", numeric: true, cell: (b) => chance(b.hitRateBps) },
        { label: "Note", cell: (b) => (b.enough ? null : "Too few to read") },
      ],
      viz.bins.filter((b) => b.count > 0),
    ),
    notes: [brierVerdict(viz), ...viz.notes],
  });
};

// ── a league without a model ────────────────────────────────────────────────

/** `mantua_analyze_market` off the NFL → the prices and the stored facts. */
export const scheduleResearch: FactAdapter = (data) => {
  const team = text(data["team"]);
  const opponent = text(data["opponent"]);
  if (team === null || opponent === null || !Array.isArray(data["facts"])) return null;
  const market = rec(data["market"]);
  const book = rec(data["book"]);
  const live = rec(data["live"]);
  const bookName = text(book?.["name"]);
  const weather = text(rec(data["weather"])?.["text"]);
  return card(data["side"] === "draw" ? `The draw: ${opponent}` : `${team} against ${opponent}`, {
    pairs: pairs([
      ["Side", team],
      [
        "Mantua market price",
        market === null
          ? "No market is open for this side"
          : (chance(market["impliedProbabilityBps"]) ?? "No price yet"),
      ],
      [
        "Sportsbook line, vig removed",
        parts(chance(book?.["probabilityBps"]), book === null ? null : bookName),
      ],
      ["Live score (home–away)", score(live?.["homeScore"], live?.["awayScore"])],
      ["Weather", weather],
    ]),
    facts: arr(data["facts"]).flatMap((f) => text(f) ?? []),
    notes: ["Mantua has no model for this league, so there is no Mantua estimate."],
  });
};
