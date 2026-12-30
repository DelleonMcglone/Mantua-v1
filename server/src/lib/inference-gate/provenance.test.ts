/**
 * D-204: which tools' results a model is given whole, by name, and the
 * conditions the tracing behind that list rests on. A name that joins or
 * leaves the list is a decision about what is sent to an outside provider:
 * trace the tool's reads first, then change it here.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { isAuthorized, permissionFor } from "../data-sources/rights-registry.ts";
import { approvedModelSignals, readEligibility } from "../ev/signal.ts";
import { readSettings, settingsAt } from "../sizing/settings.ts";
import { deniedSources } from "./gate.ts";
import { TOOL_SOURCES } from "./provenance.ts";

/** Outside data, every source of it authorized. */
const CLEARED = [
  "assess_contract",
  "attribution",
  "compare_game",
  "compare_venue_prices",
  "costs",
  "expected_value",
  "exposure",
  "find_contract",
  "game_market",
  "get_stadium_weather",
  "liquidity",
  "list_games",
  "nfl_research",
  "nfl_table",
  "nfl_week",
  "pnl",
  "portfolio",
  "routing_rehearsal",
  "scenarios",
  "size_position",
  "slate_opportunities",
];
/** Mantua's own records and nothing else. */
const OWN_RECORDS = [
  "create_job",
  "escalate_to_human",
  "fund_job",
  "get_account_context",
  "get_job_status",
  "get_platform_status",
  "get_portfolio",
  "get_user_wallet",
  "manage_wallet",
  "mantua_arm_exit",
  "mantua_get_policy",
  "mantua_list_exits",
  "mantua_preview_action",
  "search_help",
  "send",
  "settle_job",
  "start_paper_order",
  "troubleshoot",
];
/** Their own terms bar it: D-204 did not, and could not, authorize them. */
const BARRED = ["espn-site-api", "sportradar-nfl", "kalshi"];

void test("the tools whose sources are all authorized are exactly these", () => {
  const whole = Object.entries(TOOL_SOURCES).filter(([, sources]) =>
    sources.every((s) => isAuthorized(s, "external_inference", "anthropic")),
  );
  const names = (own: boolean) =>
    whole
      .filter(([, sources]) => (sources.length === 0) === own)
      .map(([tool]) => tool)
      .sort();
  assert.deepEqual(names(false), CLEARED);
  assert.deepEqual(names(true), OWN_RECORDS);
});

void test("ESPN, Sportradar and Kalshi are on none of the cleared tools, and deny every tool they are on", () => {
  for (const s of BARRED)
    assert.equal(permissionFor(s, "external_inference", "anthropic"), "prohibited", s);
  for (const tool of [...CLEARED, ...OWN_RECORDS])
    for (const s of BARRED) assert.ok(!TOOL_SOURCES[tool].includes(s), `${tool}: ${s}`);
  for (const [tool, sources] of Object.entries(TOOL_SOURCES))
    for (const s of sources.filter((x) => BARRED.includes(x)))
      assert.ok(deniedSources(tool, "anthropic").includes(s), `${tool}: ${s}`);
});

void test("the tracing holds only while no model signal is approved and nothing is sized", () => {
  const retrace =
    "re-trace the provenance of assess_contract, slate_opportunities, size_position and attribution first " +
    "(inference-gate/provenance.ts): a research finding (ESPN, Sportradar) or a loss limit (their finals) can now reach a result the model is given whole";
  assert.equal(
    approvedModelSignals(readEligibility()),
    0,
    `a model signal is approved: ${retrace}`,
  );
  const now = Date.now();
  const { versions } = readSettings();
  assert.equal(
    settingsAt(versions, now)?.settings.mode,
    "no_trades",
    `sizing is switched on: ${retrace}`,
  );
  // One already written for a later date fails today, not on that day.
  for (const v of versions.filter((x) => x.validFrom > now))
    assert.equal(
      v.settings.mode,
      "no_trades",
      `sizing is to be switched on by version ${String(v.version)}: ${retrace}`,
    );
});
