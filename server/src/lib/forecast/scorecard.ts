/**
 * Task 090 (roadmap P0.4) — the production performance scorecard as a
 * versioned, reproducible Markdown document rendered from one
 * `/api/calibration` response. Nothing here reads a database or a feed:
 * the report JSON is the only input, and its SHA-256 is printed so two
 * readers can prove they rendered the same thing.
 *
 * Forecast quality, market disagreement, hypothetical simulation and
 * realized execution are kept in separate sections under their own
 * labels (roadmap operating principle); the limitations section is
 * generated from the report's own counts, never hand-written. Pure.
 */

import { createHash } from "node:crypto";
import type { CalibrationReport } from "../../routes/calibration.ts";
import type { Metrics } from "./scoring.ts";
import type { ShadowModelReport } from "./team-strength/shadow-report.ts";
import {
  bps,
  ci,
  dash,
  int,
  minDetectableBrierDiff,
  num,
  pct,
  sbps,
  table,
  usd,
  yesNo,
} from "./scorecard-format.ts";

export const SCORECARD_VERSION = "2026-11-04.1";

/** Task 106 — the look and `promotable` exist from criteria 2026-11-05.1 on. */
type ScorecardPromotion = Omit<ShadowModelReport["promotion"], "look" | "promotable"> &
  Partial<Pick<ShadowModelReport["promotion"], "look" | "promotable">>;

/** Fields added to the report by later tasks (088, 089, 106); rendered when present. */
interface ShadowExtras {
  promotion: ScorecardPromotion;
  alignmentVersion?: string;
  alignment?: {
    checkpoint: string;
    pairs: number;
    aligned: number;
    windowHours: number | null;
    medianGapHours: number | null;
    p90GapHours: number | null;
  }[];
  pairedAligned?: number;
  promotionAligned?: ScorecardPromotion;
}
export type ScorecardInput = Omit<CalibrationReport, "shadow" | "totals" | "confidence"> & {
  /** Task 108 field, absent on reports rendered before it. */
  confidence?: CalibrationReport["confidence"];
  shadow: (Omit<ShadowModelReport, keyof ShadowExtras> & ShadowExtras)[];
  totals: Omit<
    CalibrationReport["totals"],
    "shadowRows" | "closingCapturedAfterKickoff" | "checkpointRows"
  > & {
    /** Task 089 field, absent on earlier reports. */
    closingCapturedAfterKickoff?: number;
    /** Absent on reports rendered before this task shipped. */
    shadowRows?: number;
    /** Task 103 — absent from reports rendered before the legacy checkpoint rows existed. */
    checkpointRows?: number;
  };
};

export interface ScorecardOptions {
  /** Where the JSON came from (URL or file path), printed for provenance. */
  source: string;
  renderedAt: Date;
}

const h2 = (t: string) => `\n## ${t}\n\n`;
const metricsRow = (name: string, m: Metrics): string[] => [
  name,
  int(m.n),
  num(m.agent.brier),
  num(m.agent.logLoss),
  int(m.reference.n),
  num(m.reference.brier),
  num(m.reference.logLoss),
  m.calibrationErrorBps === null ? dash : `${(m.calibrationErrorBps / 100).toFixed(1)} pts`,
];
const METRIC_HEADERS = [
  "Slice",
  "n",
  "Brier (model)",
  "Log loss (model)",
  "n with reference",
  "Brier (reference)",
  "Log loss (reference)",
  "Calibration error",
];

function sampleSection(r: ScorecardInput): string {
  const t = r.totals;
  const rows: string[][] = [
    ["Ledger records", int(t.records)],
    ["Unique views (one per side per session)", int(t.views)],
    ["Scoreable (settled, pregame, not voided)", int(t.scoreable)],
    ["Pending (not yet settled)", int(t.pending)],
    ["Voided", int(t.voided)],
    ["Logged at or after kickoff (excluded from every score)", int(t.afterKickoff)],
  ];
  if (t.shadowRows !== undefined)
    rows.push(["Shadow-model rows (scored only in section 4)", int(t.shadowRows)]);
  if (t.checkpointRows !== undefined)
    rows.push(["Legacy checkpoint rows (paired only in section 4)", int(t.checkpointRows)]);
  if (t.closingCapturedAfterKickoff !== undefined)
    rows.push([
      "Closing references captured post-kickoff and replaced at read time",
      int(t.closingCapturedAfterKickoff),
    ]);
  return h2("1. Sample") + table(["Count", "Value"], rows) + coverageBlock(r);
}

/** Task 104 — the denominator: resolved games against the ledger. */
function coverageBlock(r: ScorecardInput): string {
  const c = r.coverage;
  if (!c) return "";
  const share = (n: number) =>
    c.resolvedGames === 0 ? "—" : `${int(n)} (${((100 * n) / c.resolvedGames).toFixed(1)}%)`;
  return (
    `\n**Forecast coverage (version ${c.version})** — resolved regular-season games` +
    (c.firstGameAt && c.lastGameAt
      ? ` from ${c.firstGameAt.slice(0, 10)} to ${c.lastGameAt.slice(0, 10)}`
      : "") +
    `\n\n` +
    table(
      ["Resolved games with…", "Count (share)"],
      [
        ["any ledger row", share(c.resolvedGames - c.noForecastAtAll)],
        ["a legacy pregame view", share(c.legacyPregameView)],
        ["a legacy pregame view with a sportsbook reference", share(c.legacyPregameViewWithBook)],
        ["a settled pregame row", share(c.settledInLedger)],
        ["a shadow t24 row", share(c.shadowT24)],
        ["a shadow t1 row", share(c.shadowT1)],
        ["a legacy checkpoint t24 row", share(c.checkpointT24)],
        ["a legacy checkpoint t1 row", share(c.checkpointT1)],
        ["a scheduled pair (shadow + checkpoint, same checkpoint)", share(c.scheduledPairs)],
      ],
    ).replace(/^\n/, "") +
    `\nTotal resolved games: ${int(c.resolvedGames)}.\n`
  );
}

function qualitySection(r: ScorecardInput): string {
  const slices = [
    metricsRow("All views", r.all),
    metricsRow("Proposed to a user", r.proposed),
    metricsRow("Not proposed", r.notProposed),
    metricsRow("Fills only", r.tradesOnly),
    ...Object.entries(r.byHorizon).map(([k, m]) => metricsRow(`Horizon ${k}`, m)),
    ...Object.entries(r.byConfidence).map(([k, m]) => metricsRow(`Confidence ${k}`, m)),
    ...Object.entries(r.byLeague).map(([k, m]) => metricsRow(`League ${k}`, m)),
    ...Object.entries(r.byModelVersion).map(([k, m]) => metricsRow(`Model ${k}`, m)),
  ];
  const bins = r.all.bins
    .filter((b) => b.count > 0)
    .map((b) => [
      `${String(b.fromBps / 100)}–${String(b.fromBps / 100 + 10)}%`,
      int(b.count),
      bps(b.meanPredictedBps),
      bps(b.hitRateBps),
      b.meanPredictedBps === null || b.hitRateBps === null
        ? dash
        : sbps(b.meanPredictedBps - b.hitRateBps),
    ]);
  return (
    h2("2. Forecast quality — legacy independent model") +
    "The reference is the de-vigged sportsbook line at forecast time when the feed carried one, else the Mantua pool price. Lower Brier and log loss are better.\n\n" +
    table(METRIC_HEADERS, slices) +
    "\n**Calibration by predicted band (all views)**\n\n" +
    table(["Band", "n", "Mean predicted", "Hit rate", "Predicted − observed"], bins)
  );
}

function matchedSection(r: ScorecardInput): string {
  const g = r.homeGap;
  return (
    h2("3. Matched games — independent model vs sportsbook line (home perspective)") +
    table(
      ["Measure", "Value"],
      [
        ["Games (latest pregame view each)", int(g.games)],
        ["Games with a book line", int(g.gamesWithBook)],
        ["Mean gap, independent − book", sbps(g.meanGapBps)],
        ["Median gap", sbps(g.medianGapBps)],
        ["Share of games below the book", pct(g.shareBelowBook)],
        ["Brier — independent", num(g.agentBrier)],
        ["Brier — book", num(g.bookBrier)],
        ["Paired Brier difference (independent − book)", num(g.pairedBrierDiff)],
        ["95% interval", ci(g.pairedBrierCi95)],
        [
          "Picks — independent (correct / picks / passes)",
          `${int(g.agentPicks.correct)} / ${int(g.agentPicks.picks)} / ${int(g.agentPicks.passes)}`,
        ],
        [
          "Picks — book",
          `${int(g.bookPicks.correct)} / ${int(g.bookPicks.picks)} / ${int(g.bookPicks.passes)}`,
        ],
        [
          "Home favourites: hit rate independent vs book",
          `${int(g.homeFavourite.games)} games — ${pct(g.homeFavourite.agentHitRate)} vs ${pct(g.homeFavourite.bookHitRate)}`,
        ],
      ],
    )
  );
}

/** Task 108 — does the model sit too close to 50%? Three reads and a temperature grid. */
function confidenceSection(r: ScorecardInput): string {
  const c = r.confidence;
  if (!c) return "";
  const fit = (f: { slope: number; intercept: number } | null) =>
    f === null ? dash : `slope ${f.slope.toFixed(2)}, intercept ${f.intercept.toFixed(2)}`;
  const pts = (x: number | null) => (x === null ? dash : `${(x * 100).toFixed(1)} pts`);
  const rows = [
    ["Settled pregame views / with a book line", `${int(c.n)} / ${int(c.nWithReference)}`],
    ["Mean |p − 50%| — model", pts(c.extremity.modelMeanAbs)],
    ["Mean |p − 50%| — book", pts(c.extremity.referenceMeanAbs)],
    [
      "Difference, model − book (negative = model nearer 50%)",
      c.extremity.diff === null
        ? dash
        : `${c.extremity.diff > 0 ? "+" : ""}${(c.extremity.diff * 100).toFixed(1)} pts, 95% ${c.extremity.diffCi95 ? `[${(c.extremity.diffCi95[0] * 100).toFixed(1)}, ${(c.extremity.diffCi95[1] * 100).toFixed(1)}]` : dash}`,
    ],
    ["Share of views where the model is nearer 50%", pct(c.extremity.shareModelNearer50)],
    [
      "Market slope: logit(model) on logit(book) (1 = same spread)",
      fit(
        c.marketSlope.slope === null || c.marketSlope.intercept === null
          ? null
          : { slope: c.marketSlope.slope, intercept: c.marketSlope.intercept },
      ),
    ],
    [
      "Outcome slope — model (1 = calibrated, > 1 = underconfident)",
      c.outcomeSlope.model === null
        ? dash
        : `${fit(c.outcomeSlope.model)}${c.outcomeSlope.model.ci95 ? `, 95% ${ci(c.outcomeSlope.model.ci95, 2)}` : ""}`,
    ],
    ["Outcome slope — book", fit(c.outcomeSlope.reference)],
  ];
  const grid = table(
    ["τ (log-odds stretch)", "Brier train", "Brier test", "Brier all"],
    c.temperature.rows.map((t) => [String(t.tau), num(t.train), num(t.test), num(t.all)]),
  );
  return (
    h2("3b. Confidence — does the model sit too close to 50%?") +
    table(["Measure", "Value"], rows) +
    `\n**Temperature grid** (chronological split: ${int(c.temperature.nTrain)} train / ${int(c.temperature.nTest)} test; one stretch applied to the model's log-odds, scored out of sample)\n\n` +
    grid +
    `\nRecommendation: ${c.temperature.note}.\n\n_${c.reading}_\n`
  );
}

function criteriaTable(p: ScorecardPromotion): string {
  return table(
    ["Criterion", "Required", "Observed", "Met"],
    p.criteria.map((c) => [c.name, c.required, c.observed, c.met === null ? dash : yesNo(c.met)]),
  );
}

/** Task 106 — which pre-declared look the sample is at, and whether an all-met result decides. */
function lookLine(p: ScorecardPromotion): string {
  if (!p.look || p.promotable === undefined) return "";
  const stage = p.look.decides
    ? "decides"
    : p.look.minPairedGames === 0
      ? "below the first look"
      : "a checkpoint, not a decision";
  return `; look: ${p.look.name} (n ≥ ${String(p.look.minPairedGames)}, ${stage}); promotion proposed: ${yesNo(p.promotable)}`;
}

function shadowSection(r: ScorecardInput): string {
  if (r.shadow.length === 0)
    return h2("4. Shadow models vs legacy") + "_No shadow rows on the ledger yet._\n";
  return (
    h2("4. Shadow models vs legacy (matched games, home perspective)") +
    r.shadow
      .map((s) => {
        const head =
          `### ${s.modelVersion}\n\n` +
          table(
            ["Measure", "Value"],
            [
              ["Rows / settled / paired", `${int(s.rows)} / ${int(s.settled)} / ${int(s.paired)}`],
              [
                "Rows by checkpoint",
                Object.entries(s.byCheckpoint)
                  .map(([k, v]) => `${k}: ${String(v)}`)
                  .join(", ") || dash,
              ],
              [
                "Brier — shadow / legacy / book",
                `${num(s.shadow.brier)} / ${num(s.legacy.brier)} / ${num(s.book.brier)}`,
              ],
              [
                "Log loss — shadow / legacy / book",
                `${num(s.shadow.logLoss)} / ${num(s.legacy.logLoss)} / ${num(s.book.logLoss)}`,
              ],
              ["Paired Brier difference (shadow − legacy)", num(s.pairedBrierDiff)],
              ["95% bootstrap interval", ci(s.pairedBrierCi95)],
              ...(s.pairedAligned !== undefined
                ? [
                    [
                      "Pairs inside the alignment window",
                      `${int(s.pairedAligned)} (windows ${s.alignmentVersion ?? dash})`,
                    ],
                  ]
                : []),
            ],
          );
        const bands =
          "\n**Favourite bands (by the book's line)**\n\n" +
          table(
            ["Band", "n", "Home won", "Book", "Shadow", "Legacy"],
            s.favouriteBands.map((b) => [
              b.band,
              int(b.n),
              pct(b.won),
              pct(b.book),
              pct(b.shadow),
              pct(b.legacy),
            ]),
          );
        const subgroups =
          "\n**Subgroups**\n\n" +
          table(
            ["Subgroup", "n", "Brier shadow", "Brier legacy"],
            s.subgroups.map((g) => [g.name, int(g.n), num(g.shadowBrier), num(g.legacyBrier)]),
          );
        const disagreement =
          "\n**Disagreement with the closing line** (forecast disagreement, not a trading claim)\n\n" +
          table(
            ["|shadow − closing|", "n", "Shadow side won", "Brier shadow", "Brier closing"],
            s.disagreement.map((d) => [
              d.band,
              int(d.n),
              int(d.shadowSideWon),
              num(d.shadowBrier),
              num(d.closingBrier),
            ]),
          );
        const alignment = s.alignment
          ? "\n**Time alignment of the pairs**\n\n" +
            table(
              ["Checkpoint", "Pairs", "Aligned", "Window (h)", "Median gap (h)", "p90 gap (h)"],
              s.alignment.map((a) => [
                a.checkpoint,
                int(a.pairs),
                int(a.aligned),
                a.windowHours === null ? dash : String(a.windowHours),
                num(a.medianGapHours, 2),
                num(a.p90GapHours, 2),
              ]),
            )
          : "";
        const promotion =
          `\n**Promotion criteria ${s.promotion.version} — every pair (best available)**: all met: ${yesNo(s.promotion.allMet)}${lookLine(s.promotion)}\n\n` +
          criteriaTable(s.promotion) +
          (s.promotionAligned
            ? `\n**Promotion criteria — aligned pairs only (equal information)**: all met: ${yesNo(s.promotionAligned.allMet)}${lookLine(s.promotionAligned)}\n\n` +
              criteriaTable(s.promotionAligned)
            : "");
        return head + bands + subgroups + disagreement + alignment + promotion;
      })
      .join("\n")
  );
}

function marketSection(r: ScorecardInput): string {
  const c = r.all.closingLineValue;
  const row = (name: string, s: typeof r.clv.all) => [
    name,
    int(s.n),
    sbps(s.meanClvBps),
    sbps(s.medianClvBps),
    pct(s.sharePositive),
    pct(s.winRate),
  ];
  return (
    h2("5. Market movement and closing-line value — evidence, not profit") +
    `Closing line = the last pre-kickoff reference. Moves toward the model: ${int(c.towardAgent)} of ${int(c.n)} (mean ${sbps(c.meanMoveTowardAgentBps)} in the model's direction).\n\n` +
    table(
      ["Selection set", "n", "Mean CLV", "Median CLV", "Share positive", "Selected side win rate"],
      [
        row("All", r.clv.all),
        row("Executable (pool reference)", r.clv.executable),
        row("Reference only (book line — not tradeable)", r.clv.referenceOnly),
      ],
    ) +
    `\nSkipped: no reference ${int(r.clv.skipped.noReference)}, no closing ${int(r.clv.skipped.noClosing)}, no selection ${int(r.clv.skipped.noSelection)}.\n`
  );
}

function simulationSection(r: ScorecardInput): string {
  const s = r.tradeSimulation;
  const a = s.assumptions;
  return (
    h2("6. Hypothetical trade simulation — never executed") +
    `> ${s.disclaimer}\n\n` +
    table(
      ["Measure", "Value"],
      [
        [
          "Assumptions",
          `stake ${usd(a.stakeUsdc)}, fee ${String(a.feeRateBps)} bps × (1 − p) on the gross input, edge ≥ ${String(a.edgeThresholdBps)} bps over the all-in cost, fill ${a.fillModel}, min depth ${usd(a.minLiquidityUsdc)}`,
        ],
        ["Candidates", int(s.candidates)],
        [
          "Skipped (no pool quote / thin depth / no edge / unsettled)",
          `${int(s.skipped.noPoolQuote)} / ${int(s.skipped.thinOrUnknownDepth)} / ${int(s.skipped.noEdge)} / ${int(s.skipped.unsettled)}`,
        ],
        [
          "Simulated trades / decided / wins",
          `${int(s.trades)} / ${int(s.decided)} / ${int(s.wins)}`,
        ],
        ["Staked / net P&L / ROI", `${usd(s.stakedUsdc)} / ${usd(s.pnlUsdc)} / ${pct(s.roi)}`],
        ["Max drawdown", usd(s.maxDrawdownUsdc)],
        ["Mean edge at fill", sbps(s.meanEdgeBps)],
      ],
    )
  );
}

function governanceSection(r: ScorecardInput): string {
  const h = r.hitl;
  const a = r.readiness;
  return (
    h2("7. Human-in-the-loop and autonomy readiness (reported, never acted on)") +
    table(
      ["Measure", "Value"],
      [
        [
          "Proposals / approved / rejected / unfilled / pending",
          `${int(h.proposals)} / ${int(h.approved)} / ${int(h.rejected)} / ${int(h.unfilled)} / ${int(h.pending)}`,
        ],
        ["Approval rate", pct(h.approvalRate)],
        [
          "Median time to approve / reject",
          `${h.medianTimeToApproveMs === null ? dash : `${(h.medianTimeToApproveMs / 1000).toFixed(0)} s`} / ${h.medianTimeToRejectMs === null ? dash : `${(h.medianTimeToRejectMs / 1000).toFixed(0)} s`}`,
        ],
      ],
    ) +
    `\nAutonomy rules ${a.rulesVersion}: passing ${yesNo(a.passing)}; next cap step ${a.nextCapUsdc === null ? dash : usd(a.nextCapUsdc)}.\n\n` +
    table(
      ["Rule", "Passing", "Detail"],
      a.rules.map((x) => [x.rule, yesNo(x.passing), x.detail]),
    )
  );
}

export function limitations(r: ScorecardInput): string[] {
  const out: string[] = [];
  const n = r.all.n;
  out.push(
    `Legacy sample: ${String(n)} scoreable views. Brier and log loss on fewer than ~120 games are noisy; a difference of a few thousandths is not evidence.`,
  );
  for (const s of r.shadow) {
    const mdd = minDetectableBrierDiff(s.paired);
    out.push(
      `Shadow ${s.modelVersion}: ${String(s.paired)} paired games. At this n the paired-difference 95% interval clears zero only for a Brier gap of at least ${mdd === null ? "— (n < 2)" : mdd.toFixed(4)} (per-game SD 0.093 from the Tasks 085/086 replays), against the 0.005 the criteria ask for.`,
    );
    if (s.pairedAligned !== undefined && s.pairedAligned < s.paired)
      out.push(
        `Shadow ${s.modelVersion}: only ${String(s.pairedAligned)} of ${String(s.paired)} pairs sit inside the alignment window; the best-available block compares views formed at different times and is biased against the legacy model when its view is older.`,
      );
    if (s.pairedAligned === undefined)
      out.push(
        `Shadow ${s.modelVersion}: this report carries no time-alignment data (pre-Task 088); the legacy view in each pair may predate the shadow row by days.`,
      );
  }
  if (r.confidence && r.confidence.n > 0 && r.confidence.n < 120)
    out.push(
      `Confidence (section 3b) is read on ${String(r.confidence.n)} settled views; the outcome slope's interval and the temperature grid's held-out half are the parts that say whether the direction is more than noise, and neither is settled below ~120.`,
    );
  out.push(
    "The sportsbook line is a reference nobody could trade at; a gap against it is a candidate discrepancy, never an edge. Only the executable CLV set and the simulation use pool prices.",
  );
  out.push(
    "The closing line is the last recorded pre-kickoff reference; on a quiet pregame hour it can be hours old." +
      (r.totals.closingCapturedAfterKickoff === undefined
        ? " This report predates Task 089, so a closing reference captured in the 15-minute post-kickoff grace window may be an in-play line."
        : ` ${String(r.totals.closingCapturedAfterKickoff)} post-kickoff captures were replaced at read time (Task 089).`),
  );
  out.push(
    "The trade simulation is a flat-stake replay at recorded pool prices with stated fee and slippage assumptions; nothing in it was executed and realized P&L lives on the chain-derived agent ledger, not here.",
  );
  out.push(
    r.coverage === undefined
      ? "Forecast coverage (share of resolved games with a timestamp-aligned forecast and benchmark) is not in this report; it predates Task 104."
      : `Forecast coverage: ${String(r.coverage.legacyPregameView)} of ${String(r.coverage.resolvedGames)} resolved games have a legacy pregame view and ${String(r.coverage.scheduledPairs)} have a scheduled shadow/checkpoint pair; every score above is on the games the ledger covers, not on the season.`,
  );
  out.push(
    "Book lines come from one book through the ESPN feed; observations exist only from 2026-11-02 and only on ticks ESPN served.",
  );
  return out;
}

export function renderScorecard(r: ScorecardInput, o: ScorecardOptions): string {
  const json = JSON.stringify(r);
  const sha = createHash("sha256").update(json).digest("hex");
  const versions = [...new Set(r.shadow.map((s) => s.promotion.version))];
  const head =
    `# Mantua forecast scorecard — ${o.renderedAt.toISOString().slice(0, 10)}\n\n` +
    table(
      ["Provenance", "Value"],
      [
        ["Scorecard renderer", SCORECARD_VERSION],
        ["Report generated at", new Date(r.generatedAt).toISOString()],
        ["Rendered at", o.renderedAt.toISOString()],
        ["Source", o.source],
        ["Input SHA-256", sha],
        ["Legacy model versions", Object.keys(r.byModelVersion).join(", ") || dash],
        ["Shadow model versions", r.shadow.map((s) => s.modelVersion).join(", ") || dash],
        ["Promotion criteria version", versions.join(", ") || dash],
        [
          "Alignment windows version",
          r.shadow.find((s) => s.alignmentVersion)?.alignmentVersion ?? "not in report",
        ],
        ["Autonomy rules version", r.readiness.rulesVersion],
      ],
    ) +
    "\nForecast accuracy, market-price disagreement, hypothetical simulated returns and realized execution are reported in separate sections and must not be read as one number.\n";
  return (
    head +
    sampleSection(r) +
    qualitySection(r) +
    matchedSection(r) +
    confidenceSection(r) +
    shadowSection(r) +
    marketSection(r) +
    simulationSection(r) +
    governanceSection(r) +
    h2("8. Limitations (generated from this report's own counts)") +
    limitations(r)
      .map((l) => `- ${l}`)
      .join("\n") +
    "\n"
  );
}
