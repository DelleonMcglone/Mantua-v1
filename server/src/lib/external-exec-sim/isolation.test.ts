import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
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

const LIB = resolve(HERE, "..");
/** Comments describe what is absent; only code is checked. */
const codeOf = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/**
 * What a file loads at run time: static, re-exported, side-effect and dynamic
 * imports. `import type` and `export type` are erased, so they load nothing.
 */
const loads = (text: string): { spec: string; names: string }[] =>
  [
    ...text.matchAll(
      /\b(import|export)\s+([^"';]*?)\s*from\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g,
    ),
  ]
    .map((m) => {
      const g: readonly (string | undefined)[] = m;
      return { spec: g[3] ?? g[4] ?? "", names: (g[2] ?? "").trim() };
    })
    .filter((x) => !/^type\s/.test(x.names));

/** The only packages anything reached may load, and the only names from each. */
const PACKAGES: Readonly<Record<string, RegExp>> = {
  // Policy, settings, fee and correlation data files, read only.
  "node:fs": /^\{\s*readFileSync\s*\}$/,
  // A content hash in the contract-spec module.
  "node:crypto": /^\{\s*createHash\s*\}$/,
  // The test kit's assertions.
  "node:assert/strict": /^assert$/,
};

/** What no file reached may contain, whatever it imports. */
const REACHED_BANNED: readonly [string, RegExp][] = [
  ["the network", /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|https?:\/\//],
  [
    "signing or a wallet",
    /privateKey|signMessage|signTransaction|signTypedData|sendTransaction|writeContract|createWalletClient|mnemonic|apiKey/i,
  ],
  ["the environment", /\bprocess\b|import\.meta\.env|globalThis/],
  [
    "a database write",
    /\.insert\s*\(|\bdb\s*\.\s*(?:update|delete|execute|transaction)\b|\bINSERT INTO\b|drizzle/i,
  ],
  ["a ledger write", /\bappendEvents\b|\bcreateAccount\b/],
  [
    "a venue client",
    /\bpostOrder\b|\bcancelOrder\b|\bplaceOrder\b|clob\.|gamma-api|elections\.kalshi/,
  ],
  ["a file write", /\bwriteFile|\bappendFile|createWriteStream|\bunlink|\brmSync\b|\bmkdir/],
  [
    "loading by a computed name",
    /\brequire\s*\(|createRequire|\beval\s*\(|new\s+Function\b|\bimport\s*\(\s*[^"'\s]/,
  ],
];
/** Modules that hold a connection, a write or a client: reaching one is a violation by itself. */
const REACHED_MODULES =
  /\/db\/|\/env\.ts$|\/ledger\/(?:store|vault|import)|\/venue-data\/(?:.*(?:adapter|recorder|client|ws|store|write))|\/(?:circle|custody|sports|seeder-capital|capabilities)(?:\/|\.ts$)|\/routes\/|\/middleware\//;

/** Everything the entries load, directly or not, and each thing on the way that is not allowed. */
function scan(entries: readonly string[]): { reached: string[]; violations: string[] } {
  const seen = new Set<string>();
  const violations: string[] = [];
  const queue = [...entries];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    const at = relative(LIB, file);
    if (REACHED_MODULES.test(file)) violations.push(`${at} is reached`);
    for (const [what, re] of REACHED_BANNED)
      if (re.test(codeOf(text))) violations.push(`${at} touches ${what}`);
    for (const { spec, names } of loads(text)) {
      if (!spec.startsWith(".")) {
        const allowed = Object.hasOwn(PACKAGES, spec) ? PACKAGES[spec] : undefined;
        if (!allowed?.test(names)) violations.push(`${at} imports ${names} from ${spec}`);
        continue;
      }
      if (FORBIDDEN.test(spec)) violations.push(`${at} imports ${spec}`);
      const next = resolve(dirname(file), spec);
      if (existsSync(next)) queue.push(next);
      else violations.push(`${at} imports ${spec}, which was not found`);
    }
  }
  return { reached: [...seen].map((f) => relative(LIB, f)).sort(), violations };
}

void test("the same holds for everything it loads, transitively: no network, signing, wallet, ledger or database write, venue client or environment read", () => {
  const { reached, violations } = scan(sources.map((f) => join(HERE, f)));
  assert.deepEqual(violations, []);
  // The walk really follows the two checks the router runs, and the policy.
  for (const f of ["market-intel/equivalence.ts", "exposure/check.ts", "risk/policy.ts"])
    assert.ok(reached.includes(f), `${f} was not reached`);
  // And it reaches these modules only: a new one is a decision, not an accident.
  assert.deepEqual(
    reached.filter(
      (f) =>
        !/^(external-exec-sim|costs|venue-data|contract-spec|market-intel|exposure|risk|scenarios|sizing)\//.test(
          f,
        ) && !["schedule/registry.ts", "calibration/random.ts"].includes(f),
    ),
    [],
  );
});

void test("has teeth: a violation planted two imports away is found, one kind at a time", () => {
  const dir = mkdtempSync(join(tmpdir(), "exec-sim-isolation-"));
  try {
    const entry = join(dir, "entry.ts");
    writeFileSync(entry, 'import { a } from "./middle.ts";\nexport const b = a;\n');
    writeFileSync(join(dir, "middle.ts"), 'export { a } from "./deep.ts";\n');
    const planted = (code: string): string[] => {
      writeFileSync(join(dir, "deep.ts"), `${code}\nexport const a = 1;\n`);
      return scan([entry]).violations;
    };
    assert.deepEqual(planted("// fetch( in a comment is not code"), []);
    // Written with the name apart, so that this file itself imports nothing of the kind.
    const from = (names: string, spec: string): string =>
      `import ${names} from ${JSON.stringify(spec)};`;
    const env = join(LIB, "..", "env.ts");
    const store = join(LIB, "ledger", "store.ts");
    const db = join(LIB, "..", "db", "client.ts");
    for (const f of [env, store, db]) assert.ok(existsSync(f), f);
    for (const [what, code] of [
      ["network", 'await fetch("x");'],
      ["network module", from("https", "node:https")],
      ["socket", 'new WebSocket("x");'],
      ["signing", "account.signTypedData(x);"],
      ["wallet package", from("{ createClient }", "viem")],
      ["side-effect import", `import ${JSON.stringify("viem")};`],
      ["environment", "export const k = process.env.KEY;"],
      ["environment module", from("{ env }", relative(dir, env))],
      ["ledger write", "await appendEvents(db, xs);"],
      ["ledger store", from("{ x }", relative(dir, store))],
      ["database write", "await db.insert(t).values(v);"],
      ["database client", from("{ db }", relative(dir, db))],
      ["venue client", "client.cancelOrder(id);"],
      ["file write", from("{ writeFileSync }", "node:fs")],
      ["other crypto", from("{ createSign }", "node:crypto")],
      ["computed import", "await import(name);"],
      ["missing module", 'import "./gone.ts";'],
    ] as const)
      assert.ok(planted(code).length > 0, `${what} was not found`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test("nothing outside this directory loads the module yet; a file that does must be added to the scan", () => {
  const src = resolve(LIB, "..");
  const users = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts") && !f.startsWith(join("lib", "external-exec-sim")))
    .filter((f) =>
      loads(readFileSync(join(src, f), "utf8")).some((x) => x.spec.includes("external-exec-sim")),
    );
  assert.deepEqual(users, []);
});

void test("no limit is written here and no policy is taken from a caller: the one reader is policy-limits.ts", () => {
  for (const f of sources) {
    const code = codeOf(read(f));
    if (f !== "policy-limits.ts")
      assert.ok(!/readPolicy|risk\/policy|policy\.json/.test(code), `${f} reads the policy itself`);
    if (f !== "test-kit.ts")
      assert.ok(!/maxPct\w+\s*:\s*[\d.]/.test(code), `${f} writes a policy limit`);
  }
  assert.match(
    codeOf(read("policy-limits.ts")),
    /committedPolicy = \(\): Policy => readPolicy\(\)/,
  );
  assert.ok(
    !/policy/i.test(
      /export interface ExecutorDeps \{[^}]*\}/.exec(read("executor.ts"))?.[0] ?? "policy",
    ),
  );
  assert.ok(!Object.keys(api).some((k) => /policy|caps/i.test(k)));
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
