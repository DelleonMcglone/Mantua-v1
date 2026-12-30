/**
 * Plan B2 without a database: what the portfolio change says when it
 * cannot be read, that it never throws or holds a response back, the
 * optimizer's line, and the two assistant tools: offered only with the
 * switch on, and silent while a source is not cleared for a model. The
 * figures are tested against Postgres in `portfolio-change-db.test.ts`.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { DB } from "../../db/client.ts";
import { FORBIDDEN, toApi, type ToolContext } from "../assistant/registry.ts";
import { PORTFOLIO_TOOLS } from "../assistant/rules.ts";
import {
  ifCleared,
  jointRiskTool,
  PORTFOLIO_INTEL_TOOLS,
  portfolioChangeTool,
} from "../assistant/tools-portfolio.ts";
import { offeredTools, TOOLS } from "../assistant/tools.ts";
import { MODEL_URL } from "../exposure/correlation-model.ts";
import { deniedSources } from "../inference-gate/gate.ts";
import { sourcesOfTool } from "../inference-gate/provenance.ts";
import { NOT_SIMULATED_NOTE, ZERO_CORRELATION_NOTE } from "../portfolio-intel/change-report.ts";
import { NO_SIGNAL_REASON } from "../portfolio-intel/optimizer.ts";
import { assemble } from "./assemble.ts";
import { optimizerLine, portfolioChangeOf } from "./portfolio-change.ts";
import { frame, snapshot } from "./preview-fake.ts";
import type { Preview } from "./types.ts";

let reads = 0;
/** A database nothing may read: any use of it throws, and is counted. */
const NO_DB = new Proxy(
  {},
  {
    get: () => {
      reads += 1;
      throw new Error("secret connection text");
    },
  },
) as unknown as DB;
/** A database that never answers. */
const forever = new Promise(() => undefined);
const asked: string[] = [];
const released: unknown[] = [];
/** A pool whose connection answers `answers` statements and then no more. */
const poolThat = (answers: number): DB => {
  let left = answers;
  const client = {
    query: (q: string | { text: string }) => {
      asked.push(typeof q === "string" ? q : q.text);
      left -= 1;
      return left >= 0 ? Promise.resolve({ rows: [] }) : forever;
    },
    release: (destroy: boolean) => released.push(destroy),
  };
  return { $client: { connect: () => Promise.resolve(client) } } as unknown as DB;
};
const preview = (expiresAt = Date.now() + 60_000): Preview => ({
  ...assemble(snapshot(), frame({ expiresAt })),
  changes: [],
});
/** The change of a preview the test hands over. */
const changeOf = async (db: DB, p: Preview, o?: { limitMs?: number; signal?: AbortSignal }) => {
  const c = await portfolioChangeOf(db, () => Promise.resolve(p), o);
  assert.ok(c);
  return c;
};
const ctx = { db: NO_DB, now: Date.now(), accountId: "paper-a" } satisfies ToolContext;

void test("a failed read is unavailable with a fixed reason, never a throw or the error's own text", async () => {
  const c = await changeOf(NO_DB, preview());
  assert.ok(c.status === "unavailable");
  assert.deepEqual([c.reason, c.optimizer], ["the stored data could not be read", null]);
});

void test("a read that does not answer is given up at the limit", async () => {
  const t0 = performance.now();
  const c = await changeOf(poolThat(2), preview(), { limitMs: 30 });
  assert.ok(c.status === "unavailable" && c.reason === "the analysis took too long");
  assert.ok(performance.now() - t0 < 2000);
  // the statement in flight is not waited for, its connection is closed and nothing more is asked
  assert.deepEqual(released, [true]);
  const n = asked.length;
  assert.equal(n, 3);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(asked.length, n);
  // the next one has its turn
  const next = await changeOf(NO_DB, preview());
  assert.ok(next.status === "unavailable" && /could not be read/.test(next.reason));
});

void test("a caller that has gone stops the analysis at once, long before the limit", async () => {
  const gone = new AbortController();
  const n = asked.length;
  const t0 = performance.now();
  const c = changeOf(poolThat(2), preview(), { signal: gone.signal, limitMs: 3000 });
  setTimeout(() => {
    gone.abort();
  }, 20);
  assert.equal((await c).status, "unavailable");
  assert.ok(performance.now() - t0 < 1500, String(performance.now() - t0));
  assert.equal(released.at(-1), true);
  // gone before it began: no connection is taken
  const before = [asked.length, released.length];
  assert.equal(before[0], n + 3);
  await changeOf(poolThat(9), preview(), { signal: gone.signal, limitMs: 3000 });
  assert.deepEqual([asked.length, released.length], before);
});

void test("the limit covers reading the preview itself, and a preview that does not exist is null", async () => {
  const t0 = performance.now();
  const c = await portfolioChangeOf(poolThat(9), () => new Promise<null>(() => undefined), {
    limitMs: 30,
  });
  assert.ok(c?.status === "unavailable" && c.reason === "the analysis took too long");
  assert.ok(performance.now() - t0 < 1500);
  assert.equal(await portfolioChangeOf(poolThat(9), () => Promise.resolve(null)), null);
});

void test("an expired preview has no change to show, and nothing more is read", async () => {
  const n = asked.length;
  const old = await changeOf(poolThat(9), preview(Date.now() - 1));
  assert.ok(old.status === "unavailable" && /expired/.test(old.reason));
  assert.ok(asked.slice(n).every((q) => /^(begin|set local|rollback)/.test(q)));
});

void test("the optimizer's line says no action and why, and never shows an allocation", () => {
  assert.equal(
    optimizerLine({ status: "no_action", reasons: [NO_SIGNAL_REASON] }),
    `Portfolio optimizer: no action. Reason: ${NO_SIGNAL_REASON}`,
  );
  assert.match(optimizerLine({ status: "refused", reasons: ["x"] }), /not available. Reason: x$/);
  assert.doesNotMatch(optimizerLine({ status: "allocated", reasons: ["buy 100"] }), /\d/);
});

void test("the note on the zero correlation is true of every stored model version", () => {
  const doc = JSON.parse(readFileSync(MODEL_URL, "utf8")) as {
    versions: { estimates: Record<string, { rho: number; small: boolean }> }[];
  };
  assert.match(ZERO_CORRELATION_NOTE, /is zero/);
  for (const v of doc.versions)
    for (const [kind, e] of Object.entries(v.estimates))
      assert.deepEqual([kind, e.rho, e.small], [kind, 0, false]);
});

void test("switch off: the assistant is offered the allowlist itself; on: two read tools more", () => {
  for (const off of [undefined, {}, { PORTFOLIO_INTEL: "0" }, { MARKET_INTEL: "operator" }])
    assert.equal(offeredTools(off), TOOLS);
  const on = offeredTools({ PORTFOLIO_INTEL: "operator" });
  assert.deepEqual(on.slice(0, TOOLS.length), TOOLS);
  assert.deepEqual(
    on.slice(TOOLS.length).map((t) => [t.name, t.kind]),
    [
      ["portfolio_change", "read"],
      ["portfolio_joint_risk", "read"],
    ],
  );
  for (const t of on.slice(TOOLS.length)) {
    assert.doesNotMatch(t.name.replaceAll("_", " "), FORBIDDEN);
    assert.doesNotMatch(
      t.description,
      /\b(change|update|set|place|execute|cancel|withdraw|transfer|live)\b/i,
    );
    const api = toApi(t).input_schema as { type: string; additionalProperties?: boolean };
    assert.deepEqual([api.type, api.additionalProperties], ["object", false]);
  }
});

void test("rights: while a source is not cleared the tools read nothing and give no figure, gate off included", async () => {
  delete process.env["INFERENCE_GATE"];
  reads = 0;
  const input = { add: [{ contractId: "c", side: "yes" as const, contracts: 10 }], reduce: [] };
  for (const [name, r] of [
    ["portfolio_change", await portfolioChangeTool.run(input, ctx)],
    ["portfolio_joint_risk", await jointRiskTool.run({}, ctx)],
  ] as const) {
    const x = r as Record<string, unknown>;
    assert.deepEqual(Object.keys(x).sort(), ["account", "error", "note", "screen"]);
    assert.match(String(x["error"]), /not cleared for use by an AI model/);
    // every source behind the figures is named in the entry; two are closed by their own terms (D-204)
    assert.deepEqual(sourcesOfTool(name), [
      "espn-site-api",
      "sportradar-nfl",
      "nflverse",
      "the-odds-api",
      "polymarket-intl",
    ]);
    assert.deepEqual(deniedSources(name, "anthropic"), ["espn-site-api", "sportradar-nfl"]);
  }
  assert.equal(reads, 0);
});

void test("rights: one source not cleared is enough to read nothing", async () => {
  let read = 0;
  const f = () => {
    read += 1;
    return Promise.resolve({ figure: 1 });
  };
  for (const tool of ["portfolio_change", "portfolio_joint_risk"])
    for (const one of sourcesOfTool(tool) ?? []) {
      const x = (await ifCleared(tool, f, () => [one])) as Record<string, unknown>;
      assert.match(String(x["error"]), new RegExp(`not cleared.*\\(${one}\\)`));
    }
  assert.equal(read, 0);
  assert.deepEqual(await ifCleared("portfolio_change", f, () => []), { figure: 1 });
  assert.equal(read, 1);
});

void test("an answer from either tool must say it is paper", () => {
  for (const t of PORTFOLIO_INTEL_TOOLS) assert.ok(PORTFOLIO_TOOLS.has(t.name), t.name);
});

void test("the what-if takes contracts and sizes only: a forecast, model, cost, risk state or account type is refused", () => {
  const ok = { add: [{ contractId: "c", contracts: 10 }] };
  const parses = (x: unknown) => portfolioChangeTool.input.safeParse(x).success;
  assert.ok(parses(ok));
  for (const extra of ["accountType", "models", "riskState", "events", "capitalUsd", "seed"])
    assert.ok(!parses({ ...ok, [extra]: "paper" }), extra);
  for (const extra of ["costUsd", "probability", "price"])
    assert.ok(!parses({ add: [{ ...ok.add[0], [extra]: 1 }] }), extra);
  assert.ok(!parses({}), "nothing to change");
  assert.ok(!parses({ add: [{ contractId: "c", contracts: 1.5 }] }));
  assert.ok(!parses({ add: Array.from({ length: 6 }, () => ok.add[0]) }));
  assert.match(NOT_SIMULATED_NOTE, /not available/);
});
