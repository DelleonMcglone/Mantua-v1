import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { HOSTS, hostsIn } from "./hosts.ts";
import { getDataSource } from "./registry.ts";
import { OBSERVED_BEYOND_REGISTER, RIGHTS_QUESTIONS, rightsFor, rightsRegister } from "./rights.ts";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

void test("every outside host in server code is classified", () => {
  const skip = new Set(["lib/data-sources/registry.ts", "lib/data-sources/hosts.ts"]);
  const missing: string[] = [];
  for (const file of sourceFiles(SRC)) {
    const rel = relative(SRC, file);
    if (skip.has(rel)) continue;
    for (const h of hostsIn(readFileSync(file, "utf8"))) {
      if (h.endsWith(".example") || h.endsWith(".test")) continue;
      if (!(h in HOSTS)) missing.push(`${h} (${rel})`);
    }
  }
  assert.deepEqual(missing, [], "classify these in lib/data-sources/hosts.ts");
});

void test("every source host names registry entries", () => {
  for (const [host, c] of Object.entries(HOSTS)) {
    if (c.kind !== "source") continue;
    assert.ok(c.ids.length > 0, host);
    for (const id of c.ids) assert.ok(getDataSource(id), `${host}: ${id} not in the registry`);
  }
});

void test("hostsIn reads http, https and wss hosts", () => {
  assert.deepEqual(hostsIn("x https://A.b.com/p wss://c.d.io y http://e.org"), [
    "a.b.com",
    "c.d.io",
    "e.org",
  ]);
});

void test("rights answer every question for every source", () => {
  for (const { id, rights } of rightsRegister()) {
    for (const q of RIGHTS_QUESTIONS) assert.ok(rights[q], `${id}: ${q}`);
  }
});

void test("rights never approve what the registry does not record", () => {
  for (const { id, rights } of rightsRegister()) {
    // Never recorded anywhere in the registry: always unknown.
    for (const q of [
      "retain",
      "derivatives",
      "transfer_on_acquisition",
      "model_provider",
      "settlement",
    ] as const) {
      assert.equal(rights[q].decision, "unknown", `${id}: ${q}`);
    }
    if (rights.redistribute.decision === "approved") assert.fail(`${id}: redistribute approved`);
  }
});

void test("rights follow the registry's uses", () => {
  const espn = rightsFor("espn-site-api");
  assert.ok(espn);
  assert.equal(espn.store.decision, "approved");
  assert.equal(espn.display.decision, "approved");
  assert.equal(espn.model_training.decision, "unknown");
  assert.equal(espn.commercial_use.decision, "unknown");
  assert.equal(rightsFor("kalshi")?.commercial_use.decision, "prohibited");
  assert.equal(rightsFor("retrosheet")?.commercial_use.decision, "restricted");
  // needs_owner sources get nothing, whatever they list
  assert.equal(rightsFor("x-api")?.display.decision, "unknown");
  assert.equal(rightsFor("missing"), undefined);
});

void test("each observed use names a registry source and is not already approved", () => {
  for (const o of OBSERVED_BEYOND_REGISTER) {
    const r = rightsFor(o.source);
    assert.ok(r, `${o.source} not in the registry`);
    assert.notEqual(r[o.question].decision, "approved", `${o.source} ${o.question}`);
  }
});
