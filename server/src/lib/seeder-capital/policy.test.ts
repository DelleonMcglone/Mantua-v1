import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Alert } from "../alerts.ts";
import { capitalAlertsFrom } from "./alerts.ts";
import { DEFAULT_POLICY } from "./engine.ts";
import {
  type CapitalState,
  DEFAULT_PRIORITY,
  decideCommitment,
  type FundingCandidate,
  fmt,
  planFunding,
  prioritize,
} from "./policy.ts";
import { capitalReportFrom } from "./report.ts";

const USDC = 1_000_000n;
const NOW = 1_800_000_000;
const state = (over: Partial<CapitalState> = {}): CapitalState => ({
  balanceRaw: 100n * USDC,
  reservedRaw: 0n,
  exposureRaw: 0n,
  activeMarkets: 0,
  deployedTodayRaw: 0n,
  blocked: null,
  ...over,
});
const game = (over: Partial<FundingCandidate> & { gameKey: string }): FundingCandidate => ({
  leagueId: "nba",
  marketIds: ["m0", "m1"],
  startsAtSeconds: NOW + 3600,
  ranked: false,
  nationalBroadcast: false,
  demand: 0,
  ...over,
});

void describe("capital policy (D-189)", () => {
  void it("refuses a zero or negative amount and an unverified balance", () => {
    assert.equal(decideCommitment(DEFAULT_POLICY, state(), 0n).ok, false);
    const d = decideCommitment(DEFAULT_POLICY, state({ balanceRaw: null }), USDC);
    assert.ok(!d.ok && d.refusal === "balance_unverified");
  });

  void it("orders games by league weight × kickoff decay × event and demand bonuses", () => {
    const ordered = prioritize(
      [
        game({ gameKey: "late-nba", startsAtSeconds: NOW + 48 * 3600 }),
        game({ gameKey: "soon-nba", startsAtSeconds: NOW + 3600 }),
        game({ gameKey: "nfl", leagueId: "nfl", startsAtSeconds: NOW + 30 * 3600 }),
        game({ gameKey: "ranked-nba", startsAtSeconds: NOW + 3600, ranked: true, demand: 20 }),
        game({ gameKey: "muted", leagueId: "wnba" }),
      ],
      { ...DEFAULT_PRIORITY, leagueWeights: { nfl: 3, wnba: 0 } },
      NOW,
    ).map((g) => g.gameKey);
    // nfl 3 × 0.5^(30/24) ≈ 1.26 beats a plain NBA game an hour out (≈ 0.97).
    assert.deepEqual(ordered, ["ranked-nba", "nfl", "soon-nba", "late-nba"]);
    assert.ok(!ordered.includes("muted"), "a league weighted 0 is never funded");
  });

  void it("funds whole games only and keeps trying smaller games after a refusal", () => {
    const policy = {
      ...DEFAULT_POLICY,
      minReserveRaw: 0n,
      maxExposureRaw: 1000n * USDC,
      dailyDeployLimitRaw: 1000n * USDC,
    };
    const plan = planFunding(
      policy,
      state({ balanceRaw: 50n * USDC }),
      [game({ gameKey: "soccer", marketIds: ["h", "a", "d"] }), game({ gameKey: "two" })],
      18n * USDC,
    );
    assert.deepEqual(
      plan.funded.map((f) => f.candidate.gameKey),
      ["two"],
    );
    assert.equal(plan.refused[0]?.candidate.gameKey, "soccer");
    assert.equal(plan.refused[0]?.refusal, "insufficient_balance");
  });

  void it("formats base units as USDC", () => {
    assert.equal(fmt(12_500_000n), "12.5 USDC");
    assert.equal(fmt(-1n), "-0.000001 USDC");
  });
});

void describe("capital report (D-189)", () => {
  void it("utilization, volume, cost, realized P&L and efficiency", () => {
    const r = capitalReportFrom(
      [
        {
          marketId: "a",
          status: "reclaimed",
          spentRaw: 16n * USDC,
          reservedRaw: 18n * USDC,
          returnedRaw: 17n * USDC,
          gasCostWei: 10n ** 15n,
        },
        {
          marketId: "b",
          status: "committed",
          spentRaw: 16n * USDC,
          reservedRaw: 18n * USDC,
          returnedRaw: null,
          gasCostWei: 10n ** 15n,
        },
        {
          marketId: "c",
          status: "unverified",
          spentRaw: null,
          reservedRaw: 18n * USDC,
          returnedRaw: null,
          gasCostWei: null,
        },
      ],
      64n * USDC,
      66n * USDC,
    );
    assert.equal(r.deployedRaw, 32n * USDC);
    assert.equal(r.outstandingRaw, 34n * USDC);
    assert.equal(r.utilization, 34 / 100);
    assert.equal(r.realizedPnlRaw, 1n * USDC);
    assert.equal(r.operatingCostWei, 2n * 10n ** 15n);
    assert.equal(r.liquidityEfficiency, 2);
    assert.equal(r.markets, 3);
  });
});

void describe("capital alerts (D-189)", () => {
  const base = {
    snapshot: { takenAt: new Date(NOW * 1000), balanceRaw: 100n * USDC, blocked: null },
    unverified: 0,
    paused: null,
    gasCooldownUntil: null,
    config: { live: true, lowBalanceAlertRaw: 25n * USDC, policy: DEFAULT_POLICY },
    nowMs: NOW * 1000 + 60_000,
  };
  const ids = (a: Alert[]) => a.map((x) => `${x.id}:${x.severity}`);
  void it("quiet when healthy", () => {
    assert.deepEqual(capitalAlertsFrom(base), []);
  });
  void it("low and critical balance, unverified balance, unverified commitments, cooldown, pause", () => {
    assert.deepEqual(
      ids(capitalAlertsFrom({ ...base, snapshot: { ...base.snapshot, balanceRaw: 20n * USDC } })),
      ["seeder_balance_low:warn"],
    );
    assert.deepEqual(
      ids(capitalAlertsFrom({ ...base, snapshot: { ...base.snapshot, balanceRaw: 5n * USDC } })),
      ["seeder_balance_low:critical"],
    );
    assert.deepEqual(
      ids(capitalAlertsFrom({ ...base, snapshot: { ...base.snapshot, balanceRaw: null } })),
      ["seeder_balance_unverified:critical"],
    );
    assert.deepEqual(
      ids(
        capitalAlertsFrom({
          ...base,
          unverified: 2,
          paused: { reason: "x" },
          gasCooldownUntil: new Date(NOW * 1000 + 3_600_000),
        }),
      ),
      [
        "seeder_commitment_unverified:critical",
        "seeder_paused:info",
        "seeder_gas_station_exhausted:critical",
      ],
    );
  });
  void it("no balance alerts while the seeder is not activated", () => {
    assert.deepEqual(
      capitalAlertsFrom({
        ...base,
        config: { ...base.config, live: false },
        snapshot: { ...base.snapshot, balanceRaw: 0n },
      }),
      [],
    );
  });
});
