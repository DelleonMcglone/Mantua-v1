import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { capabilityOn } = await import("./capabilities.ts");
type Capability = Parameters<typeof capabilityOn>[0];

const ALL: Capability[] = ["MARKET_INTEL", "PORTFOLIO_INTEL", "EXEC_SIM_ROUTING", "AGENT_INFRA"];
const SRC = resolve(import.meta.dirname, "..");

/** The four values as env.ts itself reads them, in a process of its own. */
function loaded(vars: Record<string, string>): {
  ok: boolean;
  on: string[];
  values: Record<string, string>;
} {
  const base = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !(ALL as string[]).includes(k)),
  );
  const run = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `const { env } = await import(${JSON.stringify(join(SRC, "env.ts"))});
       const { capabilityOn } = await import(${JSON.stringify(join(SRC, "lib", "capabilities.ts"))});
       console.log("ON" + JSON.stringify(${JSON.stringify(ALL)}.filter((k) => capabilityOn(k, "operator"))));
       console.log("VALUES" + JSON.stringify(Object.fromEntries(${JSON.stringify(ALL)}.map((k) => [k, env[k]]))));`,
    ],
    { cwd: resolve(SRC, ".."), env: { ...base, ...vars }, encoding: "utf8", timeout: 60_000 },
  );
  const on = run.stdout.split("\n").find((l) => l.startsWith("ON"));
  const line = run.stdout.split("\n").find((l) => l.startsWith("VALUES"));
  return {
    ok: run.status === 0,
    on: on ? (JSON.parse(on.slice(2)) as string[]) : [],
    values: line ? (JSON.parse(line.slice(6)) as Record<string, string>) : {},
  };
}

void test("A1: unset, blank and 0 are off for everyone", () => {
  for (const c of ALL)
    for (const settings of [{}, { [c]: undefined }, { [c]: "" }, { [c]: "0" }])
      for (const audience of ["operator", "user"] as const)
        assert.equal(capabilityOn(c, audience, settings), false, `${c} ${audience}`);
});

void test("A1: any value that is not an exact level is off", () => {
  for (const c of ALL)
    for (const value of ["1", "true", "on", "Operator", "users ", "user", "all"])
      for (const audience of ["operator", "user"] as const)
        assert.equal(capabilityOn(c, audience, { [c]: value }), false, `${c}=${value}`);
});

void test("A1: operator opens the operator side only; users opens both, where allowed", () => {
  for (const c of ALL) {
    assert.equal(capabilityOn(c, "operator", { [c]: "operator" }), true, c);
    assert.equal(capabilityOn(c, "user", { [c]: "operator" }), false, c);
  }
  for (const c of ["MARKET_INTEL", "PORTFOLIO_INTEL"] as const) {
    assert.equal(capabilityOn(c, "operator", { [c]: "users" }), true, c);
    assert.equal(capabilityOn(c, "user", { [c]: "users" }), true, c);
  }
  for (const c of ["EXEC_SIM_ROUTING", "AGENT_INFRA"] as const)
    for (const audience of ["operator", "user"] as const)
      assert.equal(capabilityOn(c, audience, { [c]: "users" }), false, `${c} has no user level`);
});

void test("A1: no switch turns on another", () => {
  for (const on of ALL)
    for (const other of ALL)
      if (on !== other)
        assert.equal(
          capabilityOn(other, "operator", { [on]: "operator" }),
          false,
          `${on} → ${other}`,
        );
});

void test("A1: env.ts leaves all four unset by default, reads each on its own, and refuses a bad value", () => {
  assert.deepEqual(loaded({}), { ok: true, on: [], values: {} });
  assert.deepEqual(loaded({ MARKET_INTEL: "", AGENT_INFRA: "operator" }), {
    ok: true,
    on: ["AGENT_INFRA"],
    values: { AGENT_INFRA: "operator" },
  });
  for (const bad of [
    { MARKET_INTEL: "Operator" },
    { PORTFOLIO_INTEL: "1" },
    { EXEC_SIM_ROUTING: "users" },
    { AGENT_INFRA: "users" },
  ])
    assert.equal(loaded(bad).ok, false, JSON.stringify(bad));
});

void test("A1: an unknown audience is not an operator", () => {
  for (const audience of ["users", "User", "anonymous", "", undefined, null])
    for (const c of ALL)
      assert.equal(
        capabilityOn(c, audience as never, { [c]: "operator" }),
        false,
        String(audience),
      );
});

/** Every file that reads a switch, so a new reader is a reviewed change. */
const READERS: readonly string[] = [
  // Plans B2 and B3: what the preview and its assistant tools offer on top
  join("lib", "assistant", "tools.ts"),
  join("routes", "ops-preview.ts"),
  join("routes", "assistant.ts"),
  join("lib", "assistant", "eval-controlled.ts"), // B4: made-up data only
  join("scripts", "assistant-eval.ts"),
  join("lib", "assistant", "tools-slate.ts"), // B1: compare_game's venue rows
];

void test("A1: only the listed files read a switch, and none is read around capabilities.ts", () => {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
    (f) => /\.tsx?$/.test(f) && !f.endsWith(".test.ts"),
  );
  const own = [join("lib", "capabilities.ts"), "env.ts"];
  const readers = files.filter(
    (f) =>
      !own.includes(f) &&
      /\b(MARKET_INTEL|PORTFOLIO_INTEL|EXEC_SIM_ROUTING|AGENT_INFRA)\b|capabilities\.[jt]s\b/.test(
        readFileSync(join(SRC, f), "utf8"),
      ),
  );
  assert.deepEqual(readers.sort(), [...READERS].sort());
});
