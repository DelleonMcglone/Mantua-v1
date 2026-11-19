/**
 * Task 007 — the real file and git plumbing behind the vault door: the
 * plan's status (tracked, unchanged since its commit, its commit and
 * hash), the append-only access log (JSON lines), the code's git head,
 * and the frozen manifest written with the plan. Paths are relative to
 * the repository root.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { LOG_PATH, PLAN_PATH, type VaultDeps, type VaultLogEntry } from "../lib/vault/access.ts";
import {
  familyHash,
  FAMILIES,
  frozenVersion,
  importClosure,
  type Family,
} from "../lib/vault/freeze.ts";
import { MODEL_VERSIONS } from "../lib/benchmark/versions.ts";
import { REGISTRY } from "../lib/models/registry.ts";

export const REPO = resolve(import.meta.dirname, "..", "..", "..");
export const SRC = resolve(import.meta.dirname, "..");
export const FROZEN_PATH = "docs/vault/frozen.json";

const git = (...args: string[]): string =>
  execFileSync("git", args, { cwd: REPO, encoding: "utf8" }).trim();
const quiet = (...args: string[]): boolean => {
  try {
    execFileSync("git", args, { cwd: REPO, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

export const vaultDeps: VaultDeps = {
  planStatus: () => {
    const path = join(REPO, PLAN_PATH);
    const exists = existsSync(path);
    return {
      exists,
      tracked: exists && quiet("ls-files", "--error-unmatch", PLAN_PATH),
      clean: exists && quiet("diff", "--quiet", "HEAD", "--", PLAN_PATH),
      commit: exists ? git("log", "-1", "--format=%H", "--", PLAN_PATH) : "",
      sha256: exists ? createHash("sha256").update(readFileSync(path)).digest("hex") : "",
    };
  },
  readLog: () => {
    const p = join(REPO, LOG_PATH);
    return existsSync(p)
      ? readFileSync(p, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as VaultLogEntry)
      : [];
  },
  appendLog: (e) => {
    const p = join(REPO, LOG_PATH);
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, `${JSON.stringify(e)}\n`);
  },
  now: () => new Date(),
  gitHead: () => git("rev-parse", "HEAD"),
};

/** Uncommitted changes under server/src (the evaluation must run on committed code). */
export const dirtySource = (): string => git("status", "--porcelain", "--", "server/src");

export interface FrozenManifest {
  families: Record<Family, { entry: string; hash: string; files: string[] }>;
  candidates: { name: string; family: Family; version: string }[];
}

/** The candidates and their frozen versions, from the code as it is now. */
export function manifest(): FrozenManifest {
  const fam = (f: Family) => ({
    entry: FAMILIES[f],
    hash: familyHash(f, SRC),
    files: importClosure(join(SRC, FAMILIES[f])).map((p) => p.slice(SRC.length + 1)),
  });
  const families = { "task-004-005": fam("task-004-005"), "task-003": fam("task-003") };
  const base = [
    ...REGISTRY.map((e) => [e.name, e.version] as const),
    ["v_adjustments", "task-004"] as const,
  ];
  return {
    families,
    candidates: [
      ...[...new Map(base)].map(([name, v]): FrozenManifest["candidates"][number] => ({
        name,
        family: "task-004-005",
        version: frozenVersion(v, families["task-004-005"].hash),
      })),
      ...Object.keys(MODEL_VERSIONS).map((name): FrozenManifest["candidates"][number] => ({
        name,
        family: "task-003",
        version: frozenVersion("task-003", families["task-003"].hash),
      })),
    ],
  };
}

export const readFrozen = (): FrozenManifest =>
  JSON.parse(readFileSync(join(REPO, FROZEN_PATH), "utf8")) as FrozenManifest;
export const writeFrozen = (m: FrozenManifest): void => {
  mkdirSync(dirname(join(REPO, FROZEN_PATH)), { recursive: true });
  writeFileSync(join(REPO, FROZEN_PATH), `${JSON.stringify(m, null, 2)}\n`);
};
