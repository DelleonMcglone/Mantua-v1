import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, "../..");
const SCRIPTS = [
  "scripts/paper-admin.ts",
  "scripts/paper-trading.ts",
  "scripts/paper-replay.ts",
].map((s) => join(SRC, s));
const own = readdirSync(HERE)
  .filter((f) => f.endsWith(".ts") && !f.includes(".test.") && !f.includes("-fake."))
  .map((f) => join(HERE, f));

/** Every source file reachable from the paper engine and its scripts by relative or package imports. */
function reachable(): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [...own, ...SCRIPTS];
  while (queue.length) {
    const f = queue.pop() as string;
    if (files.has(f)) continue;
    files.add(f);
    const src = readFileSync(f, "utf8");
    // a type-only import is erased at runtime: it is not a path
    const runtime = src.replace(/^(?:import|export) type [^;]*;/gm, "");
    for (const m of runtime.matchAll(
      /(?:(?:import|export)[^"';]*?from\s+|import\(\s*)["']([^"']+)["']/g,
    )) {
      const spec = m[1];
      if (spec.startsWith(".")) queue.push(resolve(dirname(f), spec));
      else
        packages.add(
          spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0],
        );
    }
  }
  return { files, packages };
}

void describe("the paper engine has no path to real trading (Task 027)", () => {
  const { files, packages } = reachable();
  void it("walks the whole runtime import graph (the ledger, P&L, risk, venue reads)", () => {
    for (const f of [
      "lib/ledger/store.ts",
      "lib/pnl/get-pnl.ts",
      "lib/risk/status-read.ts",
      "lib/venue-data/read-rows.ts",
    ])
      assert.ok(files.has(join(SRC, f)), f);
  });
  void it("no file it can reach places, signs or cancels a venue order, or reads a trading credential", () => {
    const forbidden = [
      /clob\.polymarket\.com\/(order|orders|cancel)/i,
      /\b(postOrder|createOrder|placeOrderOnVenue|cancelOrderOnVenue|signOrder|createAndPostOrder)\b/,
      /POLY_(API_KEY|SECRET|PASSPHRASE|ADDRESS)/,
      /privateKeyToAccount|mnemonicToAccount|fromMnemonic|new Wallet\(/,
      /process\.env\[?["'.]?\w*(PRIVATE_KEY|SECRET_KEY|API_SECRET|PASSPHRASE)/,
      /\bsignTypedData\b|\bsignTransaction\b|\bsendTransaction\b/,
    ];
    const hits = [...files].flatMap((f) => {
      const src = readFileSync(f, "utf8");
      return forbidden
        .filter((re) => re.test(src))
        .map((re) => `${f.slice(SRC.length)}: ${String(re)}`);
    });
    assert.deepEqual(hits, []);
  });
  void it("it imports no wallet, signing or venue-trading package", () => {
    const signing = [
      "viem",
      "ethers",
      "@privy-io",
      "@circle-fin",
      "@polymarket",
      "@uniswap",
      "@solana",
      "permissionless",
    ];
    assert.deepEqual(
      [...packages].filter((p) => signing.some((s) => p.startsWith(s))),
      [],
    );
  });
  void it("its own files make no network request and read no environment variable", () => {
    for (const f of own) {
      const src = readFileSync(f, "utf8");
      assert.doesNotMatch(src, /\bfetch\(|node:https?|undici|axios|process\.env/, f);
    }
  });
});
