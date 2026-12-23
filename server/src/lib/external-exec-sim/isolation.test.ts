import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as api from "./index.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(HERE)
  .filter((f) => f.endsWith(".ts"))
  .sort();
const sources = files.filter((f) => !f.endsWith(".test.ts"));
const read = (f: string): string => readFileSync(join(HERE, f), "utf8");
const specifiers = (text: string): string[] =>
  [...text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m.at(1) ?? "");

/** Native execution, custody, wallets, configuration, storage and network clients. */
const FORBIDDEN =
  /swap-route|v4-|markets-contracts|\/sports\/|circle|custody|seeder-capital|execution-gate|wallet|privy|viem|ethers|\/env(\.ts)?$|\/db\/|middleware|agent-chat|research-chat|rpc-config|node:https?|node:net|node:tls|node:dgram|node:crypto|node:child_process|undici|axios|^ws$/i;

void test("this directory imports nothing from the native execution, custody, wallet, configuration or network paths", () => {
  for (const f of files)
    for (const s of specifiers(read(f))) assert.ok(!FORBIDDEN.test(s), `${f} imports ${s}`);
});

void test("the same holds for everything it imports, transitively", () => {
  const seen = new Set<string>();
  const queue = sources.map((f) => join(HERE, f));
  const outside: string[] = [];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    for (const s of specifiers(readFileSync(file, "utf8"))) {
      assert.ok(!FORBIDDEN.test(s), `${file} imports ${s}`);
      if (!s.startsWith(".")) {
        outside.push(s);
        continue;
      }
      const next = resolve(dirname(file), s);
      assert.ok(existsSync(next), `${file} imports ${s}, which was not found`);
      queue.push(next);
    }
  }
  // The only packages reached: the test kit's assertions, and the fee schedule file reader in the costs module.
  assert.deepEqual([...new Set(outside)].sort(), ["node:assert/strict", "node:fs"]);
  const reached = [...seen].map((f) => f.slice(resolve(HERE, "..").length + 1)).sort();
  assert.ok(
    reached.every((f) => /^(external-exec-sim|costs|venue-data)\//.test(f)),
    reached.join(", "),
  );
});

void test("no source reads the wall clock, unseeded randomness, the environment or the network", () => {
  const banned: readonly [string, RegExp][] = [
    ["the wall clock", /Date\.now\s*\(|new Date\s*\(\s*\)|performance\.now/],
    ["unseeded randomness", /Math\.random/],
    ["the environment", /process\.env|import\.meta\.env/],
    ["the network", /\bfetch\s*\(|XMLHttpRequest|WebSocket|https?:\/\//],
    ["signing or keys", /privateKey|signMessage|signTransaction|signTypedData|apiKey|secret/i],
    ["timers", /setTimeout|setInterval|setImmediate/],
    // What the import scan above cannot see: a module or a global reached by a computed name.
    [
      "dynamic loading or evaluation",
      /\brequire\s*\(|\bimport\s*\(|createRequire|\beval\s*\(|new\s+Function\b|globalThis|\bprocess\b|import\.meta/,
    ],
  ];
  for (const f of sources) {
    // Comments describe what is absent; only code is checked.
    const code = read(f)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    for (const [what, re] of banned) assert.ok(!re.test(code), `${f} touches ${what}`);
  }
});

void test("the simulator is the only adapter: one implementation, one exported constructor, mode fixed to simulation", () => {
  const implementers = sources.filter((f) => /implements\s+VenueExecutionAdapter/.test(read(f)));
  assert.deepEqual(implementers, ["sim-venue.ts"]);
  const modes = [...read("types.ts").matchAll(/readonly mode:\s*([^;]+);/g)].map((m) => m[1]);
  assert.ok(modes.length >= 2);
  assert.ok(modes.every((m) => m === '"simulation"'));
  const exported = Object.keys(api).sort();
  assert.deepEqual(
    exported.filter((k) => /^create|adapter|venue/i.test(k)),
    ["createSimulatedVenue", "gatherVenueInputs", "isSimulatedVenue"],
  );
  assert.equal(
    api.createSimulatedVenue({
      venueId: "v",
      clock: { now: () => 0 },
      feeParams: {
        formula: "shares_x_rate_x_p_x_1_minus_p",
        takerRate: 0,
        exponent: 1,
        takerOnly: true,
        makerRate: 0,
        roundDecimals: 5,
        minFeeUsd: 0.00001,
      },
      feeScheduleRef: "none",
      settlementMs: 0,
      quoteTtlMs: 1,
      startingCashMicro: 0n,
    }).mode,
    "simulation",
  );
});

void test("a venue is a frozen object of closures: no venue class is exported, and nothing but createSimulatedVenue registers one", () => {
  const code = read("sim-venue.ts").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(
    !/export\s+(default\s+)?(abstract\s+)?class\b/.test(code),
    "sim-venue.ts exports a class",
  );
  // One registration, inside the factory, of the frozen object it returns.
  assert.equal([...code.matchAll(/registry\.add\(/g)].length, 1);
  assert.match(code, /const venue: SimulatedVenue = Object\.freeze\(/);
  assert.match(code, /registry\.add\(venue\);\s*return venue;/);
  assert.ok(
    !/export\s+(const|let|var)\s+registry\b|export\s*\{[^}]*\bregistry\b/.test(code),
    "the registry is exported",
  );
  for (const f of sources)
    if (f !== "sim-venue.ts")
      assert.ok(!/\bregistry\b|WeakSet/.test(read(f)), `${f} touches the venue registry`);
});

void test("fees are computed only by the costs module: no fee formula is written in this directory", () => {
  for (const f of sources) {
    const code = read(f).replace(/\/\*[\s\S]*?\*\//g, "");
    if (f !== "units.ts")
      assert.ok(!/fillFee|orderFee/.test(code), `${f} calls the fee functions directly`);
    assert.ok(!/takerRate\s*\*|makerRate\s*\*|\*\s*\(\s*1n?\s*-/.test(code), `${f} derives a fee`);
  }
  assert.match(read("units.ts"), /import \{ fillFee[^}]*\} from "\.\.\/costs\/fees\.ts"/);
});
