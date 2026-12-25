/**
 * The settings files the deployed function reads. The bundle moves every
 * source file to `api/_server.mjs`; before this check the paths to `docs/`
 * pointed outside the function there and the files were not shipped, so the
 * preview, the slate and the operator assistant answered 500 in production.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const API = join(ROOT, "api");
const tools = (await import(join(ROOT, "scripts/function-files.mjs"))) as {
  checkFunctionFiles: (code: string, root: string, outDir: string, include: string) => string[];
};
const config = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as {
  functions: { "api/index.ts": { includeFiles: string } };
};
const INCLUDE = config.functions["api/index.ts"].includeFiles;
const url = (path: string) => `new URL("${path}", import.meta.url)`;
const check = (code: string, include = INCLUDE) =>
  tools.checkFunctionFiles(code, ROOT, API, include);

void describe("the files the deployed function reads", () => {
  void it("the real bundle finds every one of them where the function runs", () => {
    // the build checks each path itself and fails on a wrong one
    execFileSync(process.execPath, [join(ROOT, "scripts/build-server.mjs")], { stdio: "pipe" });
    const code = readFileSync(join(API, "_server.mjs"), "utf8");
    const files = check(code);
    for (const f of [
      "portfolio/settings",
      "preview/settings",
      "risk/policy",
      "sizing/risk-settings",
    ])
      assert.ok(files.includes(`docs/${f}.json`), f);

    // as the function has them: the bundle and the shipped files, away from the repository
    const task = mkdtempSync(join(tmpdir(), "function-"));
    try {
      for (const f of files) {
        const path = f.includes("${") ? dirname(f) : f;
        cpSync(join(ROOT, path), join(task, path), { recursive: true });
      }
      const urls = [...code.matchAll(/new URL\(\s*"(\.\.\/docs\/[^"]+)"/g)].map((m) => m[1]);
      assert.ok(urls.length >= 10);
      for (const u of urls) JSON.parse(readFileSync(join(task, "api", u), "utf8"));
    } finally {
      rmSync(task, { recursive: true });
    }
  });
  void it("a path left as the source has it, a missing file and an unshipped file each stop the build", () => {
    assert.throws(() => check(url("../../../../docs/risk/policy.json")), /not in the repository/);
    assert.throws(() => check(url("../docs/risk/none.json")), /not in the repository/);
    assert.throws(() => check(url("../docs/risk/policy.json"), ""), /does not ship/);
    assert.throws(
      () => check("readdirSync(import.meta.dirname, import.meta.url)"),
      /does not know/,
    );
    assert.deepEqual(check(url("../docs/risk/policy.json")), ["docs/risk/policy.json"]);
  });
});
