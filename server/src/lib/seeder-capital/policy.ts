/**
 * Seeder capital engine (D-189) — the pure rules. Whether the seeder may
 * commit capital to one more market, and in what order eligible markets
 * are funded. No I/O: `engine.ts` reads the chain and the database and
 * hands the numbers in.
 *
 * Every rule fails closed. An unverified balance, an active pause, an
 * unconfirmed transaction still counted against capital, or a Gas Station
 * cooldown each refuse the commitment; nothing here can approve capital it
 * could not prove is there.
 *
 * Amounts are USDC base units (6 decimals, the ERC-20 interface), as
 * MARKET_SEED_USDC is.
 */

export interface CapitalPolicy {
  /** USDC the seeder never commits: what must remain after a commitment. */
  minReserveRaw: bigint;
  /** Funded markets with capital still out (seeded, not yet reclaimed). */
  maxActiveMarkets: number;
  /** New capital committed per UTC day (reservations included). */
  dailyDeployLimitRaw: bigint;
  /** Capital out at once: committed and not reclaimed, plus in flight. */
  maxExposureRaw: bigint;
  /** Review F-10 — each allocation's own limits, inside the global ones
   *  above. Not listed: game markets get the global limits, combos none. */
  allocations?: Partial<Record<CapitalScope, ScopeLimits>>;
}

/** Review F-10 — what a commitment's capital is for. */
export type CapitalScope = "standard" | "combo";

export interface ScopeLimits {
  maxActiveMarkets: number;
  dailyDeployLimitRaw: bigint;
  maxExposureRaw: bigint;
}

/** One allocation's usage, from the commitments recorded under it. */
export interface ScopeUsage {
  exposureRaw: bigint;
  activeMarkets: number;
  deployedTodayRaw: bigint;
}

/** The limits an allocation has. Not configured: game markets get the
 *  global limits, combos get none (fails closed). */
export function scopeLimits(policy: CapitalPolicy, scope: CapitalScope): ScopeLimits {
  const set = policy.allocations?.[scope];
  if (set) return set;
  if (scope === "standard") {
    return {
      maxActiveMarkets: policy.maxActiveMarkets,
      dailyDeployLimitRaw: policy.dailyDeployLimitRaw,
      maxExposureRaw: policy.maxExposureRaw,
    };
  }
  return { maxActiveMarkets: 0, dailyDeployLimitRaw: 0n, maxExposureRaw: 0n };
}

/** Whether an allocation can take one more commitment (global limits are
 *  checked separately, by `decideCommitment`; both must pass). `newMarket`
 *  is false for a top-up of a market already counted. */
export function decideAllocation(
  policy: CapitalPolicy,
  scope: CapitalScope,
  usage: ScopeUsage,
  amountRaw: bigint,
  newMarket = true,
): Decision {
  const l = scopeLimits(policy, scope);
  const refuse = (detail: string): Decision => ({
    ok: false,
    refusal: "allocation_limit",
    detail: `${scope} allocation: ${detail}`,
  });
  if (newMarket && usage.activeMarkets + 1 > l.maxActiveMarkets) {
    return refuse(`${String(usage.activeMarkets)} active of ${String(l.maxActiveMarkets)}`);
  }
  if (usage.deployedTodayRaw + amountRaw > l.dailyDeployLimitRaw) {
    return refuse(`${fmt(usage.deployedTodayRaw)} deployed today of ${fmt(l.dailyDeployLimitRaw)}`);
  }
  if (usage.exposureRaw + amountRaw > l.maxExposureRaw) {
    return refuse(`${fmt(usage.exposureRaw)} out of ${fmt(l.maxExposureRaw)}`);
  }
  return { ok: true };
}

export interface CapitalState {
  /** The seeder's on-chain USDC; null when the read failed or disagreed. */
  balanceRaw: bigint | null;
  /** Reserved but not yet confirmed spent (in flight or unverified). */
  reservedRaw: bigint;
  /** Committed and not reclaimed, plus `reservedRaw`. */
  exposureRaw: bigint;
  /** Markets with capital out (committed or reserved, not reclaimed). */
  activeMarkets: number;
  /** Committed or reserved since 00:00 UTC. */
  deployedTodayRaw: bigint;
  /** Set when the engine must not commit anything (switch, pause, cooldown). */
  blocked: CapitalBlock | null;
}

export type CapitalBlock =
  | { kind: "not_activated" }
  | { kind: "paused"; reason: string }
  | { kind: "gas_station_cooldown"; until: string }
  | { kind: "unreconciled"; detail: string };

export type Refusal =
  | "not_activated"
  | "paused"
  | "gas_station_cooldown"
  | "unreconciled"
  | "balance_unverified"
  | "insufficient_balance"
  | "reserve_floor"
  | "max_active_markets"
  | "daily_limit"
  | "exposure_limit"
  | "allocation_limit"
  | "invalid_amount";

export type Decision = { ok: true } | { ok: false; refusal: Refusal; detail: string };

/** Whether one more commitment of `amountRaw` fits. */
export function decideCommitment(
  policy: CapitalPolicy,
  state: CapitalState,
  amountRaw: bigint,
): Decision {
  if (state.blocked) {
    const b = state.blocked;
    const detail =
      b.kind === "paused"
        ? b.reason
        : b.kind === "gas_station_cooldown"
          ? `Gas Station limit reached; cooling down until ${b.until}`
          : b.kind === "unreconciled"
            ? b.detail
            : "the seeder has not been activated (SEEDER_LIVE)";
    return { ok: false, refusal: b.kind, detail };
  }
  if (amountRaw <= 0n) return { ok: false, refusal: "invalid_amount", detail: "amount ≤ 0" };
  if (state.balanceRaw === null) {
    return {
      ok: false,
      refusal: "balance_unverified",
      detail: "the seeder's balance could not be verified",
    };
  }
  // In-flight reservations have not left the balance yet (or have only
  // partly): count them all as spent. Conservative by construction.
  const free = state.balanceRaw - state.reservedRaw;
  if (free < amountRaw) {
    return {
      ok: false,
      refusal: "insufficient_balance",
      detail: `free ${fmt(free)} < needed ${fmt(amountRaw)}`,
    };
  }
  if (free - amountRaw < policy.minReserveRaw) {
    return {
      ok: false,
      refusal: "reserve_floor",
      detail: `would leave ${fmt(free - amountRaw)} < reserve ${fmt(policy.minReserveRaw)}`,
    };
  }
  if (state.activeMarkets + 1 > policy.maxActiveMarkets) {
    return {
      ok: false,
      refusal: "max_active_markets",
      detail: `${String(state.activeMarkets)} active of ${String(policy.maxActiveMarkets)}`,
    };
  }
  if (state.deployedTodayRaw + amountRaw > policy.dailyDeployLimitRaw) {
    return {
      ok: false,
      refusal: "daily_limit",
      detail: `${fmt(state.deployedTodayRaw)} deployed today of ${fmt(policy.dailyDeployLimitRaw)}`,
    };
  }
  if (state.exposureRaw + amountRaw > policy.maxExposureRaw) {
    return {
      ok: false,
      refusal: "exposure_limit",
      detail: `${fmt(state.exposureRaw)} out of ${fmt(policy.maxExposureRaw)}`,
    };
  }
  return { ok: true };
}

/** The state after a granted commitment, so one pass can plan many. */
export function afterCommitment(state: CapitalState, amountRaw: bigint): CapitalState {
  return {
    ...state,
    reservedRaw: state.reservedRaw + amountRaw,
    exposureRaw: state.exposureRaw + amountRaw,
    activeMarkets: state.activeMarkets + 1,
    deployedTodayRaw: state.deployedTodayRaw + amountRaw,
  };
}

// ─── Priority ──────────────────────────────────────────────────────────────

export interface PriorityConfig {
  /** League id → weight; leagues not listed get `defaultLeagueWeight`.
   *  A weight of 0 never funds that league. */
  leagueWeights: Record<string, number>;
  defaultLeagueWeight: number;
  /** Event criteria. */
  rankedBonus: number;
  nationalBroadcastBonus: number;
  /** Sooner games first: the time score halves every this many hours. */
  kickoffHalfLifeHours: number;
  /** Demand: weight on log(1 + recent views/questions about the game). */
  demandWeight: number;
}

export const DEFAULT_PRIORITY: PriorityConfig = {
  leagueWeights: { nfl: 3 },
  defaultLeagueWeight: 1,
  rankedBonus: 0.5,
  nationalBroadcastBonus: 0.5,
  kickoffHalfLifeHours: 24,
  demandWeight: 1,
};

export interface FundingCandidate {
  /** Markets of one game are funded together or not at all. */
  gameKey: string;
  leagueId: string;
  marketIds: readonly string[];
  startsAtSeconds: number;
  ranked: boolean;
  nationalBroadcast: boolean;
  /** Recent interest in the game; 0 when unknown. */
  demand: number;
}

export function priorityScore(
  c: FundingCandidate,
  cfg: PriorityConfig,
  nowSeconds: number,
): number {
  const league = cfg.leagueWeights[c.leagueId] ?? cfg.defaultLeagueWeight;
  if (league <= 0) return 0;
  const hours = Math.max(0, (c.startsAtSeconds - nowSeconds) / 3600);
  const time = Math.pow(0.5, hours / Math.max(1, cfg.kickoffHalfLifeHours));
  const event =
    1 +
    (c.ranked ? cfg.rankedBonus : 0) +
    (c.nationalBroadcast ? cfg.nationalBroadcastBonus : 0) +
    cfg.demandWeight * Math.log1p(Math.max(0, c.demand));
  return league * time * event;
}

/** Highest score first; ties by kickoff, then key (deterministic). Zero
 *  scores are dropped: a league weighted 0 is never funded. */
export function prioritize(
  candidates: readonly FundingCandidate[],
  cfg: PriorityConfig,
  nowSeconds: number,
): FundingCandidate[] {
  return candidates
    .map((c) => ({ c, s: priorityScore(c, cfg, nowSeconds) }))
    .filter((x) => x.s > 0)
    .sort(
      (a, b) =>
        b.s - a.s ||
        a.c.startsAtSeconds - b.c.startsAtSeconds ||
        a.c.gameKey.localeCompare(b.c.gameKey),
    )
    .map((x) => x.c);
}

export interface FundingPlan {
  funded: { candidate: FundingCandidate; amountRaw: bigint }[];
  refused: { candidate: FundingCandidate; refusal: Refusal; detail: string }[];
}

/**
 * Walk the prioritized games and grant whole games while capital allows.
 * A game that does not fit is refused with the first rule it broke; later,
 * smaller games are still tried (a refused soccer game's three markets do
 * not block a two-market game behind it).
 */
export function planFunding(
  policy: CapitalPolicy,
  state: CapitalState,
  ordered: readonly FundingCandidate[],
  seedRaw: bigint,
): FundingPlan {
  const plan: FundingPlan = { funded: [], refused: [] };
  let s = state;
  for (const c of ordered) {
    let trial = s;
    let refusal: Extract<Decision, { ok: false }> | null = null;
    for (let i = 0; i < c.marketIds.length; i++) {
      const d = decideCommitment(policy, trial, seedRaw);
      if (!d.ok) {
        refusal = d;
        break;
      }
      trial = afterCommitment(trial, seedRaw);
    }
    if (refusal !== null) {
      plan.refused.push({ candidate: c, refusal: refusal.refusal, detail: refusal.detail });
      continue;
    }
    s = trial;
    plan.funded.push({ candidate: c, amountRaw: seedRaw * BigInt(c.marketIds.length) });
  }
  return plan;
}

/** "12.5 USDC" from base units. */
export function fmt(raw: bigint): string {
  const neg = raw < 0n;
  const v = neg ? -raw : raw;
  const whole = v / 1_000_000n;
  const frac = (v % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole.toString()}${frac ? `.${frac}` : ""} USDC`;
}
