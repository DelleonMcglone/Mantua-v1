/**
 * What this directory, and everything it loads, may contain. The files are
 * read with the TypeScript parser. This is a guard against accidents (an
 * import or a global added without noticing), not against hostile code: code
 * written to hide what it does can always get past a reading of its source.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCode, type ParsedCode } from "../gate2/parsed-code.ts";
import * as api from "./index.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(HERE)
  .filter((f) => f.endsWith(".ts"))
  .sort();
/**
 * The one file that may load the app's database layer: the order log kept in
 * the database. It is no part of the simulator's core: nothing here but its
 * own test loads it (tested below), and `index.ts` does not export it.
 */
const DB_STORE = "order-log-db.ts";
const DB_LAYER = "../../db/client.ts";
/** Every import of a path below that is allowed, by file: the store's, and its own test's. */
const DB_IMPORTS: Partial<Record<string, readonly string[]>> = {
  [DB_STORE]: [DB_LAYER],
  // It starts itself as a second process that writes to the same log.
  "order-log-db.test.ts": [
    DB_LAYER,
    "../../db/schema/simulated-order-events.ts",
    "node:child_process",
  ],
};
const sources = files.filter((f) => !f.endsWith(".test.ts") && f !== DB_STORE);
const read = (f: string): string => readFileSync(join(HERE, f), "utf8");
/** Native execution, custody, wallets, configuration, storage and network clients. */
const FORBIDDEN =
  /swap-route|v4-|markets-contracts|\/sports\/|circle|custody|seeder-capital|execution-gate|wallet|privy|viem|ethers|\/env(\.ts)?$|\/db\/|middleware|agent-chat|research-chat|rpc-config|node:https?|node:net|node:tls|node:dgram|node:crypto|node:child_process|undici|axios|^ws$/i;

void test("this directory imports nothing from the native execution, custody, wallet, configuration or network paths", () => {
  for (const f of files)
    // Type imports too: nothing here needs even a type from those paths.
    for (const { spec } of parseCode(read(f)).loads)
      assert.ok(
        spec !== null && (!FORBIDDEN.test(spec) || DB_IMPORTS[f]?.includes(spec)),
        `${f} imports ${spec ?? "a computed name"}`,
      );
});

const LIB = resolve(HERE, "..");
/** Comments describe what is absent; only code is checked. */
const codeOf = (text: string): string => parseCode(text).code;

/** The modules that read a data file: the policy, settings, fee schedules and the correlation model. */
const DATA_READERS = [
  "costs/schedule.ts",
  "exposure/correlation-model.ts",
  "exposure/settings.ts",
  "risk/policy.ts",
  "sizing/settings.ts",
];
/** The only packages anything reached may load, the only names from each, and the only files that may. */
const PACKAGES: Readonly<Record<string, { names: readonly string[]; by: readonly string[] }>> = {
  "node:fs": { names: ["readFileSync"], by: DATA_READERS },
  // A content hash.
  "node:crypto": { names: ["createHash"], by: ["contract-spec/equivalence.ts"] },
  // The assertions of the tests' own helpers, and the suite they register.
  "node:assert/strict": {
    names: ["default"],
    by: [
      "external-exec-sim/test-kit.ts",
      "external-exec-sim/test-log-suite.ts",
      "external-exec-sim/test-scenario.ts",
    ],
  },
  "node:test": { names: ["test"], by: ["external-exec-sim/test-log-suite.ts"] },
};
/**
 * Globals no file reached may name, called or not, by themselves or as a
 * member (`deps.fetch`): each is a way to the network, the environment, keys
 * or other code.
 */
const GLOBALS = [
  "fetch",
  "global",
  "globalThis",
  "process",
  "crypto",
  "eval",
  "Function",
  "require",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "sendBeacon",
  "Worker",
];

/**
 * Members that share a global's name and are something else, by file and
 * exact text. The text of `x.fetch` is the expression around it, so an entry
 * covers that one use: a call, or handing the member on, is never covered.
 */
const MEMBERS: Readonly<Record<string, readonly string[]>> = {
  // How often a league's schedule is read: a word in a table, not a function.
  "schedule/registry.ts": [
    "fetch: FetchMode;",
    'fetch: "none"',
    'fetch: "month"',
    'fetch: "week"',
    'fetch: "day"',
    'l.fetch !== "none"',
  ],
};

const allowedMember = (at: string, m: ParsedCode["members"][number]): boolean =>
  (MEMBERS[at] ?? []).includes(m.in);

/** What no file reached may contain, whatever it imports. */
const REACHED_BANNED: readonly [string, RegExp][] = [
  ["the network", /https?:\/\//],
  [
    "signing or a wallet",
    /privateKey|signMessage|signTransaction|signTypedData|sendTransaction|writeContract|createWalletClient|mnemonic|apiKey/i,
  ],
  ["the environment", /\bprocess\b|import\.meta\.env|(?:^|[/"'`])\.env\b/],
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
  ["loading by a computed name", /createRequire|\beval\s*\(|new\s+Function\b/],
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
    const parsed: ParsedCode = parseCode(text);
    for (const [what, re] of REACHED_BANNED)
      if (re.test(parsed.code)) violations.push(`${at} touches ${what}`);
    for (const g of GLOBALS) if (parsed.names.has(g)) violations.push(`${at} names ${g}`);
    for (const m of parsed.members)
      if (GLOBALS.includes(m.name) && !allowedMember(at, m))
        violations.push(`${at} names ${m.name} in ${m.in}`);
    for (const { spec, names, typeOnly } of parsed.loads) {
      if (typeOnly) continue;
      if (spec === null) {
        violations.push(`${at} loads a computed name`);
        continue;
      }
      if (!spec.startsWith(".")) {
        const allowed = Object.hasOwn(PACKAGES, spec) ? PACKAGES[spec] : undefined;
        if (
          !allowed?.by.includes(at) ||
          names.length === 0 ||
          !names.every((n) => allowed.names.includes(n))
        )
          violations.push(`${at} imports ${names.join(", ")} from ${spec}`);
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

/** The files outside this directory that load it: the operator's simulated routing of a confirmed preview (plan B3). */
const ROUTING = ["routing-account.ts", "routing-view.ts", "routing.ts"].map((f) =>
  join("preview", f),
);
/** What the routing surface reaches that the simulator's core may not, each with its reason. */
const ROUTING_MAY: readonly string[] = [
  // Names for the turn's holder; the settings' files, and the check of their form.
  "preview/routing.ts imports randomUUID from node:crypto",
  "job-lease.ts imports randomUUID from node:crypto",
  "ev/signal.ts imports readFileSync from node:fs",
  "ev/signal.ts imports z from zod",
  "ledger/settings.ts imports readFileSync from node:fs",
  // The ledger's reader takes its types and its log from the store; nothing here appends (tested below).
  "ledger/store.ts is reached",
  "ledger/store.ts touches a ledger write",
  "venue-data/read-rows.ts is reached",
  // The app's own database client and logger, and the configuration both read.
  "external-exec-sim/order-log-db.ts imports ../../db/client.ts",
  "logger.ts imports default from pino",
  "logger.ts imports ../env.ts",
  "rpc-config.ts touches the network",
];

void test("the operator's routing surface reaches no network client, signer, wallet, custody or venue client", () => {
  const { reached, violations } = scan(ROUTING.map((f) => join(LIB, f)));
  const beyond = violations.filter(
    (v) =>
      // The database layer itself (the schema, the client and its configuration) is what it is for.
      !/^\.\.\/(?:db\/|env\.ts )/.test(v) &&
      !/ (?:touches a database write|imports [\w, ]+ from drizzle-orm|imports (?:\.\.\/)+db\/schema\/[\w-]+\.ts)$/.test(
        v,
      ),
  );
  assert.deepEqual(beyond.sort(), [...ROUTING_MAY].sort());
  assert.deepEqual(
    reached.filter((f) =>
      /(?:^|\/)(?:http|rest|adapter|recorder|ws|clob)\.ts$|^(?:sports|circle)\//.test(f),
    ),
    [],
  );
  // What it reaches that can change a row, and that it uses for reading only, the turn and the log apart.
  const writes = /\bdb\s*\.\s*(?:insert|update|delete|execute|transaction)\b|\btx\s*\.\s*insert\b/;
  assert.deepEqual(
    reached.filter(
      (f) => !f.startsWith("..") && writes.test(codeOf(readFileSync(join(LIB, f), "utf8"))),
    ),
    // Stores of the app: the surface calls their readers, and the lease's own update.
    [
      "contract-spec/settlement-store.ts",
      "contract-spec/store.ts",
      "costs/store.ts",
      "job-lease.ts",
      "ledger/store.ts",
      // Its reader of the latest paper time is used; the writer's turn is not (tested below).
      "paper-trading/turn.ts",
      // One snapshot to read the paper account in, which the database keeps read only.
      "preview/routing-account.ts",
      "preview/store.ts",
    ],
  );
  const account = codeOf(readFileSync(join(LIB, "preview", "routing-account.ts"), "utf8"));
  assert.equal([...account.matchAll(/\.transaction\(/g)].length, 1);
  assert.match(account, /accessMode: "read only"/);
});

void test("the routing surface names no writer, and its one venue is a simulated one", () => {
  const code = ROUTING.map((f) => codeOf(readFileSync(join(LIB, f), "utf8"))).join("\n");
  assert.ok(
    !/\bappendEvents\b|\bpaperTurn\b|\bplaceOrder\b|\binsertDecision\b|\binsertPreview\b|\bcreatePaperAccount\b|\.insert\(|\.update\(|\.delete\(|\.execute\(|\bsql`/.test(
      code,
    ),
  );
  assert.equal([...code.matchAll(/\bcreateSimulatedVenue\(/g)].length, 1);
  assert.equal([...code.matchAll(/\bExecutor\.open\(/g)].length, 1);
  assert.match(code, /venues: \[venue\],\s*venueAllowlist: \[SIM_VENUE\]/);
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
      ["import without spaces", 'import{request}from"undici";'],
      ["comment in an import", 'import /* it\'s */ { request } from "undici";'],
      ["comment in a dynamic import", 'await import(/* c */ "undici");'],
      ["template import", "await import(`undici`);"],
      [
        "import after a type with no semicolon",
        'export type A = number\nimport { x } from "undici"',
      ],
      ["fetch under another name", 'const f = fetch; await f("x");'],
      ["optional fetch", 'await fetch?.("x");'],
      ["fetch from global", 'const { fetch: g } = global; await g("x");'],
      ["process by a computed name", 'export const k = global["pro" + "cess"].env;'],
      ["global crypto", 'await crypto.subtle.sign("x", k, d);'],
      [
        "code between comment markers in strings",
        'const s = "/*"; await fetch("x"); const t = "*/";',
      ],
      ["reading a file", from("{ readFileSync }", "node:fs")],
      ["reading .env", 'read(".env");'],
      ["reading .env by path", 'read("../../.env.local");'],
      ["evaluation", 'eval("1");'],
      ["Function", 'const f = Function; f("return 1")();'],
      ["require", 'const x = require("undici");'],
      ["fetch as a member", 'await deps.fetch("x");'],
      ["fetch of self", 'await self.fetch("x");'],
      ["optional member fetch", 'await deps?.fetch?.("x");'],
      ["fetch by a written key", 'await deps["fetch"]("x");'],
      ["fetch given under a quoted key", 'export const deps = { "fetch": other };'],
      ["fetch given under a computed key", 'export const deps = { ["fetch"]: other };'],
      ["fetch taken by a quoted key", 'const { "fetch": f } = self; await f("x");'],
      ["fetch given as a member", "export const deps = { fetch: other };"],
      ["socket as a member", 'new net.WebSocket("x");'],
      ["require as a member", 'module.require("undici");'],
      ["beacon", 'navigator.sendBeacon("x", d);'],
      ["worker", 'new Worker("x");'],
      ["worker as a member", 'new threads.Worker("x");'],
    ] as const)
      assert.ok(planted(code).length > 0, `${what} was not found`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test("the exception for the schedule registry covers its data, never a use of fetch as a function", () => {
  const at = "schedule/registry.ts";
  const refused = (code: string): string[] =>
    parseCode(code)
      .members.filter((m) => m.name === "fetch" && !allowedMember(at, m))
      .map((m) => m.in);
  for (const code of ['x((l) => l.fetch !== "none");', 'export const l = { fetch: "week" };'])
    assert.deepEqual(refused(code), [], code);
  for (const code of [
    'l.fetch("x");',
    'l?.fetch("x");',
    'l["fetch"]("x");',
    '(l.fetch)("x");',
    'l.fetch.call(l, "x");',
    "const f = l.fetch;",
    "g(l.fetch);",
    'export const l = { "fetch": 1 };',
    'export const l = { ["fetch"]: 1 };',
  ])
    assert.equal(refused(code).length, 1, code);
});

void test("the database order log loads the app's database layer and the order log, and does nothing else the core may not", () => {
  const parsed = parseCode(read(DB_STORE));
  assert.deepEqual(
    parsed.loads.map((l) => [l.spec, [...l.names].sort()]),
    [
      [DB_LAYER, ["db"]],
      ["./order-log.ts", ["LogConflict", "ODD_TEXT", "copyEvent"]],
    ],
  );
  for (const [what, re] of REACHED_BANNED)
    if (what !== "a database write") assert.ok(!re.test(parsed.code), `it touches ${what}`);
  for (const g of GLOBALS)
    assert.ok(!parsed.names.has(g) && !parsed.members.some((m) => m.name === g), g);
  assert.ok(!/Date\.now|new Date|Math\.random|setTimeout|setInterval/.test(parsed.code));
  // One table, added to and read: no other statement.
  const tables = [...parsed.code.matchAll(/\b(?:FROM|INTO|UPDATE|TABLE|JOIN)\s+(\w+)/g)];
  assert.deepEqual(
    // `extract(… FROM clock_timestamp() - …)` reads the server's clock, not a table.
    [...new Set(tables.map((m) => m[1]).filter((t) => t !== "clock_timestamp"))],
    ["simulated_order_events"],
  );
  assert.ok(!/\b(?:UPDATE|DELETE|TRUNCATE|DROP|ALTER|MERGE)\b/.test(parsed.code));
});

void test("nothing but the routing surface and its own tests load the database order log: no other route, script, tool or simulator file can make one", () => {
  const src = resolve(LIB, "..");
  const users = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.[cm]?[jt]sx?$/.test(f))
    .filter((f) => {
      const text = readFileSync(join(src, f), "utf8");
      return (
        text.includes("order-log-db") &&
        parseCode(text).loads.some((x) => x.spec === null || x.spec.includes("order-log-db"))
      );
    });
  assert.deepEqual(users.sort(), [
    join("lib", "external-exec-sim", "order-log-db.test.ts"),
    ...["routing-account.ts", "routing-db-fake.ts", "routing-limits-db.test.ts", "routing.ts"].map(
      (f) => join("lib", "preview", f),
    ),
  ]);
  assert.ok(!Object.keys(api).some((k) => /databaseLog/i.test(k)));
});

void test("only the routing surface loads the module, and all of it is in the scan above; a file that does must be added to the scan", () => {
  const src = resolve(LIB, "..");
  const KIT = join("lib", "preview", "routing-db-fake.ts");
  const users = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.endsWith(".test.ts") &&
        // Set-up of the database tests, which only they load (below).
        f !== KIT &&
        !f.startsWith(join("lib", "external-exec-sim")),
    )
    .filter((f) =>
      // Read as text first: only a file that names the directory can load it.
      ((text) =>
        text.includes("external-exec-sim") &&
        parseCode(text).loads.some((x) => !x.typeOnly && x.spec?.includes("external-exec-sim")))(
        readFileSync(join(src, f), "utf8"),
      ),
    );
  assert.deepEqual(
    users.sort(),
    ROUTING.map((f) => join("lib", f)),
  );
  const named = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
    (f) => /\.tsx?$/.test(f) && readFileSync(join(src, f), "utf8").includes("routing-db-fake"),
  );
  assert.ok(named.length > 0 && named.every((f) => f.endsWith(".test.ts")), named.join(", "));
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
    const code = codeOf(read(f));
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
  const code = codeOf(read("sim-venue.ts"));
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
    const code = codeOf(read(f));
    if (f !== "units.ts")
      assert.ok(!/fillFee|orderFee/.test(code), `${f} calls the fee functions directly`);
    assert.ok(!/takerRate\s*\*|makerRate\s*\*|\*\s*\(\s*1n?\s*-/.test(code), `${f} derives a fee`);
  }
  assert.match(read("units.ts"), /import \{ fillFee[^}]*\} from "\.\.\/costs\/fees\.ts"/);
});
