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
function loaded(vars: Record<string, string>): { ok: boolean; values: Record<string, string> } {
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
       console.log("VALUES" + JSON.stringify(Object.fromEntries(${JSON.stringify(ALL)}.map((k) => [k, env[k]]))));`,
    ],
    { cwd: resolve(SRC, ".."), env: { ...base, ...vars }, encoding: "utf8" },
  );
  const line = run.stdout.split("\n").find((l) => l.startsWith("VALUES"));
  return {
    ok: run.status === 0,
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
  assert.deepEqual(loaded({}), { ok: true, values: {} });
  assert.deepEqual(loaded({ MARKET_INTEL: "", AGENT_INFRA: "operator" }), {
    ok: true,
    values: { AGENT_INFRA: "operator" },
  });
  assert.equal(loaded({ PORTFOLIO_INTEL: "yes" }).ok, false);
  assert.equal(loaded({ EXEC_SIM_ROUTING: "users" }).ok, false);
});

/** Every file that reads a switch, so a new reader is a reviewed change. */
const READERS: readonly string[] = [];

void test("A1: nothing reads a switch yet, and none is read around capabilities.ts", () => {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
    (f) => /\.tsx?$/.test(f) && !f.endsWith(".test.ts"),
  );
  const own = [join("lib", "capabilities.ts"), "env.ts"];
  const readers = files.filter(
    (f) =>
      !own.includes(f) &&
      /\b(MARKET_INTEL|PORTFOLIO_INTEL|EXEC_SIM_ROUTING|AGENT_INFRA)\b|capabilities\.ts"/.test(
        readFileSync(join(SRC, f), "utf8"),
      ),
  );
  assert.deepEqual(readers.sort(), [...READERS].sort());
});
