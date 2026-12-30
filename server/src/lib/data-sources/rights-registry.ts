/**
 * The data rights registry (D-191, E-3): every use Mantua makes of an
 * outside source, with its permission, the evidence for it, where the data
 * comes from upstream, which external destinations it may be sent to, and
 * how long it may be kept.
 *
 * It is the one policy source the outbound inference gate (E-1,
 * lib/inference-gate) and the model-training suspension (E-2) read.
 *
 * Rules (founder, 2026-12-19):
 *  - Recording a use grants nothing. A use is `authorized` only where a
 *    recorded decision or a read licence says so.
 *  - An unknown source, category or destination is `unverified`, and
 *    `unverified` is never allowed.
 *  - Each source, usage category and external destination is authorized on
 *    its own. Storing a source does not allow training on it; training
 *    does not allow sending it to a model provider.
 *
 * `registry.ts` stays the record of a source's licence and of the four
 * uses it has gated since Track D4. This file adds the categories that
 * record did not have and the uses that were running without an entry.
 */
import { DATA_SOURCES, getDataSource, type DataUse } from "./registry.ts";

/** What Mantua does with a source's data. The first four are registry.ts's. */
export const USAGE_CATEGORIES = [
  "ingest_store",
  "model_training",
  "display",
  "redistribute",
  /** Decide a market's outcome from it. */
  "settlement",
  /** Score a model or an assistant against it (not fit on it). */
  "evaluation",
  /** Price or fill a paper trade from it. */
  "simulation",
  /** Send it, or text derived from it, to an external model provider. */
  "external_inference",
] as const;
export type UsageCategory = (typeof USAGE_CATEGORIES)[number];

/**
 *  - `authorized`: a recorded decision or a read licence allows it;
 *  - `unverified`: running or wanted, with no verified right. Not allowed;
 *  - `suspended`: the founder ordered it stopped until verified (D-191);
 *  - `prohibited`: the terms forbid it.
 */
export type Permission = "authorized" | "unverified" | "suspended" | "prohibited";

/** External model providers content can be sent to. */
export const INFERENCE_DESTINATIONS = ["anthropic"] as const;
export type InferenceDestination = (typeof INFERENCE_DESTINATIONS)[number];

export interface RegisteredUse {
  source: string;
  category: UsageCategory;
  /** For `external_inference`: the provider. Absent for every other category. */
  destination?: InferenceDestination;
  permission: Permission;
  /** True when production does this today (or did until it was suspended). */
  existing: boolean;
  /** Where in the code the use happens. */
  where: string;
  /** The decision or licence reading behind `permission`; null when none. */
  evidence: string | null;
  /**
   * A founder's decision to do it all the same, on grounds that are the
   * founder's own. It counts only while the switch below is on, and
   * `permission` goes on saying what the provider's terms say.
   */
  override?: string;
}

/**
 * D-205 (founder, 2026-12-30): the free API data of ESPN, Kalshi and
 * Sportradar is to be used everywhere, the model included. The founder states
 * that they hold Kalshi's written approval and have an account with
 * Sportradar. No document is on file here, and each provider's published
 * terms say otherwise: the clause stays in the entry's evidence. The reading
 * and the risk are the founder's.
 */
const D205 =
  "D-205 (founder, 2026-12-30): use the provider's free API data for every research use, the model included. No permission document is on file; the reading of the terms and the risk are the founder's.";

/**
 * The one switch of the founder's overrides. Read here because `env.ts` is
 * under the review freeze. Anything but "1" is the providers' terms as read.
 * On Vercel a changed variable reaches a function only with a new deployment:
 * to roll back, remove it and redeploy.
 */
export const founderOverridesOn = (value = process.env["FOUNDER_SOURCE_OVERRIDES"]): boolean =>
  value === "1";

/** The founder authorized every source for every research use; a provider's own terms still bind. */
const D204 = "D-204 (founder, 2026-12-29)";
const D191_1 =
  "D-191 item 1: only data with verified third-party processing rights may be sent; none verified";
const D191_2 = "D-191 item 2: registered without permission; rights to be verified";

const inference = (
  source: string,
  where: string,
  permission: Permission,
  evidence: string = D191_1,
): RegisteredUse => ({
  source,
  category: "external_inference",
  destination: "anthropic",
  permission,
  existing: true,
  where,
  evidence,
});

/**
 * Uses that run (or ran) without a `registry.ts` entry, recorded as found
 * by the gap analysis (section 2.1) and D-191, and as decided in D-204.
 * D-204 ended every suspension that waited only on the founder. What stays
 * closed is closed by a provider's own terms, read 2026-12-29, and the
 * evidence names the clause; written consent from that provider changes it.
 * D-205 sends three of them to the model all the same, as overrides: see
 * `founderOverridesOn`. Training, settlement and the evaluation corpus have none.
 */
export const RECORDED_USES: readonly RegisteredUse[] = [
  // ── External AI inference (D-191 item 1, D-204) ───────────────────────
  {
    ...inference(
      "espn-site-api",
      "chat tools (agent-chat.ts, research-chat.ts), research agents, analytics assistant",
      "prohibited",
      "Disney Terms of Use, licence grant (English edition, disneytermsofuse.com): no right to use a Disney product, ESPN included, for prompting, testing or benchmarking an AI tool. A second clause bars automated extraction. D-204 keeps explicit provider restrictions.",
    ),
    override: D205,
  },
  {
    ...inference(
      "sportradar-nfl",
      "research agents (lib/research/fetch.ts), chat tools",
      "prohibited",
      "Sportradar Master Terms §2.1 (https://developer.sportradar.com/sportradar-updates/page/terms-and-conditions): the licence is for display on the properties in the order form, and data or outputs may not be used for a prediction market without Sportradar's prior written consent. No such consent and no executed order form is on file (review of 2026-12-23). Either one can change this.",
    ),
    override: D205,
  },
  inference(
    "nflverse",
    "research agents and chat tools (team and player stats)",
    "authorized",
    `${D204}. Repository licence CC BY 4.0: sharing and adapting allowed, commercially too, with attribution. The licence covers nflverse's compilation; the open questions about its upstream owners are the founder's accepted risk (nflverse-licence-verification.md). Snap counts (from Pro Football Reference, whose terms bar AI use) are not sent.`,
  ),
  inference(
    "the-odds-api",
    "chat and assistant tools that quote the sportsbook line",
    "authorized",
    `${D204}. Terms, Restrictions section (https://the-odds-api.com/terms-and-conditions.html): use in analytical tools and user-facing applications, derived values and model training allowed. Not allowed: resale as a data feed.`,
  ),
  inference(
    "polymarket-intl",
    "chat price comparisons, analytics assistant (venue books)",
    "authorized",
    `${D204}. The terms have no clause on AI (docs/audits/2026-11-05-polymarket-terms-reading.md, read again 2026-12-29). §4.2 closes the data to capital markets firms and data distributors without written agreement; that Mantua is neither is the founder's reading.`,
  ),
  {
    ...inference(
      "kalshi",
      "chat price comparisons",
      "prohibited",
      "Kalshi Data Terms of Use §II bars any use of its data with AI that generates output. Developer Agreement v1.1 §§3 and 3.1 limits the API to the member's own trading and bars sharing its data with third parties without written authorization.",
    ),
    override: D205,
  },
  // The licence was read, which is the other ground the rules above accept. It
  // clears the forecast alone: beside any other source, the result is still withheld.
  {
    ...inference(
      "nws",
      "stadium weather in the home chat, weather in the game brief",
      "authorized",
    ),
    evidence:
      "Licence read 2026-12-29: https://www.weather.gov/disclaimer, Use of NOAA/NWS Data and Products. Public domain, may be used without charge for any lawful purpose. Conditions kept: not presented as Mantua's own, no endorsement implied, not altered and shown as official. The page does not mention AI or processors.",
  },
  inference("x-api", "mantua_social_posts", "unverified"),
  inference("reddit-api", "mantua_social_posts", "unverified"),

  // ── Model training (D-191 item 2, E-2) ────────────────────────────────
  {
    source: "espn-site-api",
    category: "model_training",
    permission: "prohibited",
    existing: true,
    where:
      "lib/forecast/schedule-elo (per-league Elo from stored ESPN finals), lib/forecast/team-strength/shadow-elo.ts",
    evidence:
      "Disney Terms of Use, licence grant: no right to use a Disney product for training or testing a machine learning model. Suspended by D-191 item 2; D-204 keeps explicit provider restrictions.",
  },

  // ── Settlement ────────────────────────────────────────────────────────
  {
    source: "espn-site-api",
    category: "settlement",
    permission: "unverified",
    existing: true,
    where: "routes/cron-resolution.ts (finals, 17 leagues)",
    evidence: "D-186 chose the sources; no licence read for the use. " + D191_2,
  },
  {
    source: "sportradar-nfl",
    category: "settlement",
    permission: "unverified",
    existing: true,
    where: "routes/cron-resolution.ts (second-source check, D-186)",
    evidence: "D-186 chose the sources; agreement not yet reviewed (E-7). " + D191_2,
  },

  // ── Simulation ────────────────────────────────────────────────────────
  {
    source: "polymarket-intl",
    category: "simulation",
    permission: "authorized",
    existing: true,
    where: "lib/paper (paper fills priced from venue quotes, D-182), lib/paper-sim",
    evidence: `D-182 allowed the behaviour; ${D204} authorized the use. The terms do not bar it.`,
  },
  {
    source: "kalshi",
    category: "simulation",
    permission: "unverified",
    existing: true,
    where: "lib/paper (one stored price per paper fill, D-182)",
    evidence: "D-182 allowed the behaviour; venue terms not verified. " + D191_2,
  },
  {
    source: "polymarket-intl",
    category: "ingest_store",
    permission: "authorized",
    existing: true,
    where: "venue_observations, venue_* (lib/venue-data/store.ts), behind VENUE_DATA_ENABLED",
    evidence: `D-164 made it operator-only; ${D204} authorized the use. The terms do not bar storage.`,
  },

  ...(["ingest_store", "evaluation"] as const).map(
    (category): RegisteredUse => ({
      source: "kalshi",
      category,
      permission: "prohibited",
      existing: false,
      where: "Commercial research archive and benchmark of API order books",
      evidence:
        "Kalshi Developer Agreement v1.1 §§3–3.1 limits API use to the member's own trading. No separate authorization found. See the 2026-12-23 evaluation review.",
    }),
  ),
  // ── Evaluation ────────────────────────────────────────────────────────
  // The assistant's question set stays quarantined, example by example (D-191 item 5).
  ...(
    [
      [
        "espn-site-api",
        "prohibited",
        "Disney Terms of Use, licence grant: no testing or benchmarking of an AI tool.",
      ],
      ["sportradar-nfl", "unverified", D191_2],
      ["the-odds-api", "authorized", `${D204}. The terms allow analytics and derived values.`],
      ["nflverse", "authorized", `${D204}. CC BY 4.0, with attribution.`],
    ] as const
  ).map(
    ([source, permission, evidence]): RegisteredUse => ({
      source,
      category: "evaluation",
      permission,
      existing: true,
      where:
        "assistant eval set and research hand check (docs/strategy/data-model-ownership/eval/corpus.json, quarantined)",
      evidence,
    }),
  ),
];

const key = (source: string, category: UsageCategory, destination?: string) =>
  `${source}|${category}|${destination ?? ""}`;
const RECORDED = new Map(RECORDED_USES.map((u) => [key(u.source, u.category, u.destination), u]));

const REGISTRY_USES: ReadonlySet<string> = new Set<DataUse>([
  "ingest_store",
  "model_training",
  "display",
  "redistribute",
]);

/**
 * The permission for one source, one category and (for external
 * inference) one destination. A recorded use wins; then `registry.ts` for
 * its four uses; anything else is `unverified`.
 */
export function permissionFor(
  source: string,
  category: UsageCategory,
  destination?: string,
): Permission {
  if (trialProducts.some((p) => p.source === source)) return "prohibited";
  const recorded = RECORDED.get(key(source, category, destination));
  if (recorded?.override !== undefined && founderOverridesOn()) return "authorized";
  if (recorded) return recorded.permission;
  if (category === "external_inference") return "unverified";
  const s = getDataSource(source);
  if (!s || !REGISTRY_USES.has(category)) return "unverified";
  const live = s.status === "in_use" || s.status === "approved";
  return live && s.uses.includes(category as DataUse) ? "authorized" : "unverified";
}

/** Default deny: only `authorized` is allowed. */
export const isAuthorized = (source: string, category: UsageCategory, destination?: string) =>
  permissionFor(source, category, destination) === "authorized";

export interface Retention {
  /** Days the data may be kept; null while no window is set. */
  days: number | null;
  scope?: "fresh-nfl-research";
  rawDays?: number;
  anchor?: "first-receipt";
  status: "unset" | "set";
  basis: string;
}

/**
 * D-191 item 7: windows are set per source after contractual
 * verification. A new research window never extends a prior expiry.
 */
export function retentionFor(source: string): Retention {
  if (source === "the-odds-api")
    return {
      days: 2282,
      rawDays: 30,
      anchor: "first-receipt",
      scope: "fresh-nfl-research",
      status: "set",
      basis:
        "2026-12-23 internal policy for fresh NFL research. Raw responses for 30 days. Minimal consensus records for six years including two leap days plus 90 review days. Provider terms allow indefinite retention. Earlier deadlines prevail.",
    };
  const waitsOn =
    source === "sportradar-nfl"
      ? "the Sportradar agreement review (E-7)"
      : source === "nflverse"
        ? "the nflverse licensing verification (E-4)"
        : "contractual verification of the source";
  return { days: null, status: "unset", basis: `D-191 item 7: set after ${waitsOn}` };
}

/** Exclusive deadline in UTC milliseconds. Restores and derived copies use
 * the original receipt clock. Unknown scope or malformed provenance fails closed. */
export function researchExpiry(
  source: string,
  league: string,
  kind: string,
  firstReceipt: number,
  earlierDeadline?: number,
): number | null {
  const policy = retentionFor(source);
  if (
    league !== "nfl" ||
    policy.scope !== "fresh-nfl-research" ||
    policy.status !== "set" ||
    !Number.isSafeInteger(firstReceipt) ||
    firstReceipt <= 0
  )
    return null;
  const days = kind === "raw" ? policy.rawDays : kind === "consensus" ? policy.days : null;
  if (!days) return null;
  const expires = firstReceipt + days * 86400000;
  if (!Number.isSafeInteger(expires)) return null;
  if (earlierDeadline === undefined) return expires;
  return Number.isSafeInteger(earlierDeadline) && earlierDeadline > 0
    ? Math.min(expires, earlierDeadline)
    : null;
}

// D-196 concerns fresh internal NFL benchmarks only. A narrow grant must
// never release the assistant corpus, authorize inference or change a retention job.
export type BenchmarkRole = "results" | "consensus" | "depth";
interface BenchmarkReview {
  source: string;
  role: BenchmarkRole;
  evaluation: Permission;
  derivatives: Permission;
  retention: "permitted indefinitely" | "unverified" | "prohibited";
  terms: string;
  basis: string;
}
const reviews: readonly BenchmarkReview[] = [
  {
    source: "the-odds-api",
    role: "consensus",
    evaluation: "authorized",
    derivatives: "authorized",
    retention: "permitted indefinitely",
    terms: "https://the-odds-api.com/terms-and-conditions.html",
    basis:
      "Restrictions, 31 August 2026. Research analytics, derived values and model training permitted. No standalone raw feed or resale.",
  },
  {
    source: "sportradar-nfl",
    role: "results",
    evaluation: "unverified",
    derivatives: "unverified",
    retention: "unverified",
    terms: "https://developer.sportradar.com/sportradar-updates/page/terms-and-conditions",
    basis:
      "Master terms, 13 November 2026 §§2.1–2.3. D-185 records a signed paid agreement. Signed-in Marketplace review on 2026-12-23 showed one Development application and zero subscriptions with Status All. No executed NFL order form or written prediction-market consent was visible. This finding is limited to that account. Internal evaluation, derivatives and retention remain unverified.",
  },
  {
    source: "kalshi",
    role: "depth",
    evaluation: "prohibited",
    derivatives: "prohibited",
    retention: "prohibited",
    terms: "https://assets.kalshi.com/Kalshi-Developer-Agreement.pdf",
    basis:
      "Developer Agreement v1.1 §§3–3.1. Independent benchmark and archive outside member's own trading. Separate written license required.",
  },
];

export function benchmarkReview(source: string, league: string, role: BenchmarkRole) {
  const entry = getDataSource(source);
  if (league !== "nfl" || !entry?.leagues.includes(league)) return null;
  const review = reviews.find((r) => r.source === source && r.role === role);
  return review
    ? {
        ...review,
        league,
        reviewedOn: "2026-12-23",
        scope: "Fresh internal NFL moneyline research only",
      }
    : null;
}

export interface RightsRecord {
  source: string;
  name: string;
  licence: string;
  /** How and when the licence was read; null when it was not. */
  licensingEvidence: string | null;
  upstream: string | null;
  uses: {
    category: UsageCategory;
    destination?: string;
    permission: Permission;
    where: string;
    /** D-205: a founder's override of `permission`, in force while its switch is on. */
    override?: string;
  }[];
  /** External destinations this source's content may be sent to. */
  authorizedDestinations: InferenceDestination[];
  retention: Retention;
  benchmark: ReturnType<typeof benchmarkReview>;
}

/** Everything the registry holds about one source. */
export function rightsRecord(sourceId: string): RightsRecord | undefined {
  const s = getDataSource(sourceId);
  if (!s) return undefined;
  const review = reviews.find((r) => r.source === sourceId);
  const uses: RightsRecord["uses"] = [];
  for (const category of USAGE_CATEGORIES) {
    if (category === "external_inference") continue;
    const recorded = RECORDED.get(key(s.id, category));
    const permission = permissionFor(s.id, category);
    if (recorded || permission === "authorized")
      uses.push({
        category,
        permission,
        where: recorded?.where ?? "registry.ts uses (Track D4 gate)",
      });
  }
  for (const destination of INFERENCE_DESTINATIONS) {
    const recorded = RECORDED.get(key(s.id, "external_inference", destination));
    if (recorded)
      uses.push({
        category: "external_inference",
        destination,
        permission: recorded.permission,
        where: recorded.where,
        ...(recorded.override === undefined ? {} : { override: recorded.override }),
      });
  }
  return {
    source: s.id,
    name: s.name,
    licence: s.licence,
    licensingEvidence: s.licenceCheck ? `${s.licenceCheck.on}: ${s.licenceCheck.how}` : null,
    upstream: s.upstream ?? null,
    uses,
    authorizedDestinations: INFERENCE_DESTINATIONS.filter((d) =>
      isAuthorized(s.id, "external_inference", d),
    ),
    retention: retentionFor(s.id),
    benchmark: review ? benchmarkReview(s.id, "nfl", review.role) : null,
  };
}

/** The whole registry, one record per source. */
export const rightsRecords = (): RightsRecord[] =>
  DATA_SOURCES.flatMap((s) => rightsRecord(s.id) ?? []);

// Isolated Development entitlements. Never alias these IDs to the paid NFL source.
export const trialTerms = {
  application: "Development",
  verifiedOn: "2026-12-23",
  endDate: "2027-01-22",
  quotaPerProduct: 1000,
  requestsPerSecond: 1,
  purpose: "Internal noncommercial assessment of whether to subscribe",
  terms: "https://developer.sportradar.com/terms-and-conditions",
  sections: "1.14, 3.1–3.3, 4.1",
} as const;
export const trialProducts = [
  {
    source: "sr-trial-global-ice-hockey",
    name: "Global Ice Hockey API",
    path: "icehockey/trial/v2/en/competitions.json",
    reference:
      "https://developer.sportradar.com/ice-hockey/reference/global-ice-hockey-competitions",
  },
  {
    source: "sr-trial-global-basketball",
    name: "Global Basketball API",
    path: "basketball/trial/v2/en/competitions.json",
    reference:
      "https://developer.sportradar.com/basketball/reference/global-basketball-competitions",
  },
  {
    source: "sr-trial-global-baseball",
    name: "Global Baseball API",
    path: "baseball/trial/v2/en/competitions.json",
    reference: "https://developer.sportradar.com/baseball/reference/global-baseball-competitions",
  },
  {
    source: "sr-trial-global-american-football",
    name: "Global American Football API",
    path: "americanfootball/trial/v2/en/competitions.json",
    reference:
      "https://developer.sportradar.com/football/reference/global-american-football-competitions",
  },
  {
    source: "sr-trial-odds-comparison-player-props",
    name: "Odds Comparison Player Props API",
    path: "oddscomparison-player-props/trial/v2/en/sports.json",
    reference: "https://developer.sportradar.com/odds/reference/oc-player-props-sports",
  },
  {
    source: "sr-trial-odds-comparison-futures",
    name: "Odds Comparison Futures API",
    path: "oddscomparison-futures/trial/v2/en/sports.json",
    reference: "https://developer.sportradar.com/odds/reference/oc-futures-sports",
  },
  {
    source: "sr-trial-ncaawb",
    name: "NCAAWB API",
    path: "ncaawb/trial/v8/en/league/hierarchy.json",
    reference: "https://developer.sportradar.com/basketball/reference/ncaawb-league-hierarchy",
  },
  {
    source: "sr-trial-ncaamb",
    name: "NCAAMB API",
    path: "ncaamb/trial/v8/en/league/hierarchy.json",
    reference: "https://developer.sportradar.com/basketball/reference/ncaamb-league-hierarchy",
  },
  {
    source: "sr-trial-ncaafb",
    name: "NCAAFB API",
    path: "ncaafb/trial/v7/en/league/hierarchy.json",
    reference: "https://developer.sportradar.com/football/reference/ncaafb-league-hierarchy",
  },
  {
    source: "sr-trial-wnba",
    name: "WNBA API",
    path: "wnba/trial/v8/en/league/hierarchy.json",
    reference: "https://developer.sportradar.com/basketball/reference/wnba-league-hierarchy",
  },
  {
    source: "sr-trial-mlb",
    name: "MLB API",
    path: "mlb/trial/v8/en/league/hierarchy.json",
    reference: "https://developer.sportradar.com/baseball/reference/mlb-league-hierarchy",
  },
  {
    source: "sr-trial-nhl",
    name: "NHL API",
    path: "nhl/trial/v7/en/league/hierarchy.json",
    reference: "https://developer.sportradar.com/ice-hockey/reference/nhl-league-hierarchy",
  },
  {
    source: "sr-trial-nba",
    name: "NBA API",
    path: "nba/trial/v8/en/league/hierarchy.json",
    reference: "https://developer.sportradar.com/basketball/reference/nba-league-hierarchy",
  },
  {
    source: "sr-trial-soccer",
    name: "Soccer API",
    path: "soccer/trial/v4/en/competitions.json",
    reference: "https://developer.sportradar.com/soccer/reference/soccer-competitions",
  },
  {
    source: "sr-trial-odds-comparison-prematch",
    name: "Odds Comparison Prematch API",
    path: "oddscomparison-prematch/trial/v2/en/sports.json",
    reference: "https://developer.sportradar.com/odds/reference/oc-prematch-sports",
  },
  {
    source: "sr-trial-odds-comparison-regular",
    name: "Odds Comparison Regular API",
    path: "oddscomparison-ust1/en/us/sports.json",
    reference: "https://developer.sportradar.com/odds/v1/reference/oc-regular-sports",
  },
  {
    source: "sr-trial-nfl",
    name: "NFL API",
    path: "nfl/official/trial/v7/en/league/hierarchy.json",
    reference: "https://developer.sportradar.com/football/reference/nfl-league-hierarchy",
  },
] as const;

// Marketplace supplies dates, not a precise expiry instant. Stop at the
// start of the displayed end date UTC. Never infer renewal.
export function trialProbeAllowed(source: string, at: number) {
  return (
    Number.isSafeInteger(at) &&
    at >= Date.parse(trialTerms.verifiedOn) &&
    at < Date.parse(trialTerms.endDate) &&
    trialProducts.some((p) => p.source === source)
  );
}

export function refuseTrialInputs(...sources: (string | undefined)[]) {
  if (sources.some((s) => s?.trim().toLowerCase().startsWith("sr-trial-")))
    throw new Error("Trial product inputs cannot be scored");
}
