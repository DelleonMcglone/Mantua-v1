/**
 * Task 032 — the tool layer: one tool per analytics area, strict typed
 * inputs, four actions (a preview, its hand-off to the confirmation
 * screen, and opening or advancing a Task 033 decision), and no path to live trading, settings, the
 * risk policy, permissions, credentials or order placement.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { FORBIDDEN, toApi } from "./registry.ts";
import { ACTION_TOOL_NAMES, TOOLS } from "./tools.ts";

test("one tool per analytics area, each with a strict schema the API accepts", () => {
  assert.deepEqual(TOOLS.map((t) => t.name).sort(), [
    "assess_contract",
    "attribution",
    "compare_game",
    "costs",
    "create_preview",
    "decision_step",
    "decisions",
    "events",
    "expected_value",
    "exposure",
    "game_market",
    "liquidity",
    "list_games",
    "nfl_research",
    "nfl_table",
    "nfl_week",
    "open_decision",
    "paper_orders",
    "pnl",
    "portfolio",
    "research_findings",
    "risk_status",
    "scenarios",
    "size_position",
    "slate_opportunities",
    "start_paper_order",
    "thesis",
  ]);
  for (const t of TOOLS) {
    const api = toApi(t);
    assert.equal(api.input_schema.type, "object", t.name);
    assert.equal(
      (api.input_schema as { additionalProperties?: boolean }).additionalProperties,
      false,
      `${t.name} is strict`,
    );
    assert.ok(t.description.length > 30, t.name);
  }
});

test("only the preview, the paper-order handoff and decisions act; nothing names a forbidden capability", () => {
  assert.deepEqual(
    TOOLS.filter((t) => t.kind === "action").map((t) => t.name),
    [...ACTION_TOOL_NAMES],
  );
  for (const t of TOOLS) {
    assert.doesNotMatch(t.name.replaceAll("_", " "), FORBIDDEN, t.name);
    assert.doesNotMatch(
      t.description,
      /\b(change|update|set|place|execute|cancel|withdraw|transfer|live)\b/i,
      t.name,
    );
  }
});

test("no assistant module can reach order placement, confirmation, ledger writes or settings", () => {
  const banned =
    /from "[^"]*(paper-trading\/(place|engine|tick|store|persist|accounts)|preview\/confirm|ledger\/(store|ingest|vault)|risk\/policy|agent-send|agent-swap|market-trade|strategy-execute|x402|circle|custody|sizing\/settings-write|users\.ts)"/;
  // Task 033: the decisions the assistant advances are held to the same rule
  for (const dir of [".", "../decisions/"]) {
    const root = fileURLToPath(new URL(dir, import.meta.url));
    for (const f of readdirSync(root).filter((x) => x.endsWith(".ts")))
      assert.doesNotMatch(readFileSync(join(root, f), "utf8"), banned, f);
  }
});

test("start_paper_order places nothing: it returns the preview's confirmation link", () => {
  const src = readFileSync(fileURLToPath(new URL("./tools-actions.ts", import.meta.url)), "utf8");
  assert.doesNotMatch(src, /confirmPaperOrder|placeOrder/);
  assert.match(src, /confirmIn: confirmUrl\(previewId\)/);
});
