/**
 * Task 112 — "Research further" is a workflow, not a label.
 *
 * Owner, 2026-11-08: "Research further needs to be accessible, it shouldn't
 * be gaps in research — it should be accessible for free or payable with
 * x402." Every unresolved question the brief raises maps here to the free
 * Mantua reads that can answer it and, where those cannot, to the x402
 * marketplace keyword that finds a payable service. The agent runs the
 * free steps in one call (`mantua_research_further`); the paid ones stay
 * with the model so the cost is stated and audited.
 *
 * Pure: the plan is derived from what the analysis already knows.
 */

export interface FreeSource {
  /** The Mantua tool to call. */
  tool: string;
  args: Record<string, unknown>;
  /** What this read answers, in the user's words. */
  label: string;
}

export interface PaidSource {
  /** The x402 marketplace search keyword. */
  keyword: string;
  label: string;
}

export interface ResearchStep {
  question: string;
  why: string;
  free: FreeSource[];
  paid: PaidSource[];
}

export interface ResearchPlanInput {
  team: string;
  opponent: string;
  league?: string;
  /** The brief's unresolved questions (or the slate's equivalents). */
  unresolved: readonly string[];
  /** Evidence factors by weight, strongest first. */
  drivers: readonly string[];
  /** The brief's data-quality reasons. */
  dataQualityReasons: readonly string[];
  /** Whether a Mantua pool exists (line-movement history is only there). */
  poolOpen: boolean;
  marketId?: string | null;
}

const injuryRead = (team: string): FreeSource => ({
  tool: "get_player_injury_status",
  args: { team },
  label: `${team} open injury report`,
});
const statsRead = (team: string): FreeSource => ({
  tool: "get_team_stats",
  args: { team },
  label: `${team} record, margins and ranks`,
});
const formRead = (team: string): FreeSource => ({
  tool: "get_recent_games",
  args: { team, limit: 5 },
  label: `${team} last five results`,
});
const venuesRead = (team: string): FreeSource => ({
  tool: "mantua_prediction_market_prices",
  args: { team },
  label: "Polymarket and Kalshi prices for the same team",
});

const TEAM_STRENGTH_DRIVERS = new Set(["season record", "point differential", "recent form"]);

export function researchPlan(i: ResearchPlanInput): ResearchStep[] {
  const steps: ResearchStep[] = [];
  const league = i.league ?? "nfl";
  const has = (q: string) => i.unresolved.some((u) => u.toLowerCase().includes(q));

  if (has("quarterback")) {
    steps.push({
      question: "Who starts at quarterback?",
      why: "A quarterback on the injury report is the single input that moves the estimate most.",
      free: [injuryRead(i.team), injuryRead(i.opponent)],
      paid: [
        {
          keyword: "NFL injury news",
          label: "Beat-writer and injury-news feeds for the final designation and the inactives",
        },
      ],
    });
  }
  if (has("priced the listed absences") || i.drivers[0] === "injuries") {
    steps.push({
      question: "Has the market already priced the listed absences?",
      why: "If the book and the prediction markets agree with each other and not with Mantua, the model is likely double-counting an absence the results already reflect.",
      free: [venuesRead(i.team), formRead(i.team), formRead(i.opponent)],
      paid: [
        {
          keyword: "NFL odds line movement",
          label: "Odds-history feeds: where the line opened and how it moved on the injury news",
        },
      ],
    });
  }
  if (has("line movement")) {
    steps.push({
      question: "How has the line moved since open?",
      why: "Mantua's feed carries no opening line; a second market's price is the nearest substitute.",
      free: [
        venuesRead(i.team),
        ...(i.poolOpen && i.marketId
          ? [
              {
                tool: "get_market_history",
                args: { marketId: i.marketId, limit: 50 },
                label: "Mantua pool price history",
              },
            ]
          : []),
      ],
      paid: [{ keyword: "sports odds", label: "Odds APIs with opening and current lines" }],
    });
  }
  if (i.drivers.some((d) => TEAM_STRENGTH_DRIVERS.has(d))) {
    steps.push({
      question: "Is the team-strength read right?",
      why: "The estimate leans on season record and margins; opponent-adjusted strength and recent form can say whether that weighting holds.",
      free: [
        statsRead(i.team),
        statsRead(i.opponent),
        formRead(i.team),
        formRead(i.opponent),
        { tool: "get_standings", args: { league }, label: "League standings" },
      ],
      paid: [
        {
          keyword: "NFL team stats EPA",
          label: "Opponent-adjusted efficiency (EPA, DVOA-style) feeds",
        },
      ],
    });
  }
  if (i.drivers.includes("head-to-head")) {
    steps.push({
      question: "Is the head-to-head sample recent enough to matter?",
      why: "Old meetings carry rosters that no longer exist.",
      free: [
        {
          tool: "get_head_to_head",
          args: { teamA: i.team, teamB: i.opponent, limit: 10 },
          label: "Recent meetings",
        },
      ],
      paid: [],
    });
  }
  for (const r of i.dataQualityReasons) {
    if (r.startsWith("standings missing")) {
      steps.push({
        question: "What are the standings?",
        why: "A side's record is missing from the canonical tables.",
        free: [
          { tool: "get_standings", args: { league }, label: "League standings" },
          statsRead(i.team),
          statsRead(i.opponent),
        ],
        paid: [{ keyword: "NFL standings", label: "Standings feeds" }],
      });
    }
    if (r.startsWith("no open injury report")) {
      steps.push({
        question: "Is anyone actually hurt?",
        why: "No injury report is ingested for either side; the estimate assumes full strength.",
        free: [injuryRead(i.team), injuryRead(i.opponent)],
        paid: [{ keyword: "NFL injury report", label: "Injury-report feeds" }],
      });
    }
  }
  if (steps.length === 0) {
    steps.push({
      question: "Does anything in the inputs contradict the estimate?",
      why: "No single unresolved question stands out; check the inputs the estimate rests on.",
      free: [
        injuryRead(i.team),
        injuryRead(i.opponent),
        statsRead(i.team),
        statsRead(i.opponent),
        venuesRead(i.team),
      ],
      paid: [{ keyword: "NFL", label: "Sports data services on the marketplace" }],
    });
  }
  // One question once, in the order raised.
  const seen = new Set<string>();
  return steps.filter((s) => (seen.has(s.question) ? false : (seen.add(s.question), true)));
}

/** The distinct free reads across a plan, deduplicated by tool + args. */
export function freeReads(plan: readonly ResearchStep[]): FreeSource[] {
  const seen = new Set<string>();
  const out: FreeSource[] = [];
  for (const s of plan) {
    for (const f of s.free) {
      const k = `${f.tool}:${JSON.stringify(f.args)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(f);
    }
  }
  return out;
}

/** The distinct marketplace keywords across a plan, at most `max`. */
export function paidKeywords(plan: readonly ResearchStep[], max = 3): PaidSource[] {
  const seen = new Set<string>();
  const out: PaidSource[] = [];
  for (const s of plan) {
    for (const p of s.paid) {
      if (seen.has(p.keyword)) continue;
      seen.add(p.keyword);
      out.push(p);
      if (out.length >= max) return out;
    }
  }
  return out;
}
