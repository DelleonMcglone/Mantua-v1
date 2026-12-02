/**
 * Task 010 — the lifecycle commands (docs/runbook-shadow-mode.md).
 *
 *   npm run lifecycle -w @mantua/server -- status
 *   npm run lifecycle -w @mantua/server -- register|enter-shadow|retire model=<m> version=<v> actor=<who> reason="<why>" [frozenHash=<h>]
 *   npm run lifecycle -w @mantua/server -- promote model=<m> version=<v> actor=<who> reason="<why>" evidence=<report id>
 *   npm run lifecycle -w @mantua/server -- rollback|kill actor=<who> reason="<why>"
 *   npm run lifecycle -w @mantua/server -- restore actor=<who> reason="<why>"
 *   npm run lifecycle -w @mantua/server -- restore-check
 *
 * Every command appends one event to the lifecycle log (refused, and
 * nothing written, if the transition is invalid). `promote` and `restore`
 * need the owner at an interactive terminal typing the exact approval
 * statement: an agent can prepare the evidence but cannot approve. `kill`
 * falls back to market consensus at once (the serving path rereads within
 * 60 seconds) and the ops alerts turn critical. `restore` is refused unless
 * the model it would put back passes the D-179 check on its scored record
 * (heavy favourites not biased, log loss not worse than the sportsbook);
 * `restore-check` prints that evidence and changes nothing.
 * Slot: nfl-win-probability.
 */

import { createInterface } from "node:readline/promises";
import { db } from "../db/client.ts";
import {
  promotionStatement,
  requireHumanApproval,
  restoreStatement,
} from "../lib/lifecycle/approval.ts";
import { command, type CommandInput } from "../lib/lifecycle/commands.ts";
import { replay, servingOf, type LifecycleEvent } from "../lib/lifecycle/events.ts";
import { readinessText, restoreReadiness } from "../lib/lifecycle/restore-readiness.ts";
import { SLOT } from "../lib/lifecycle/slot-read.ts";
import { appendEvent, readEvents, SERVABLE } from "../lib/lifecycle/store.ts";
import type { EventKind } from "../lib/lifecycle/types.ts";
import { errorText } from "../lib/error-text.ts";
import { arg } from "./odds-shared.ts";
import { loadShadowData } from "./shadow-data.ts";

const KINDS: readonly EventKind[] = [
  "register",
  "enter-shadow",
  "promote",
  "rollback",
  "kill",
  "restore",
  "retire",
];

async function typedApproval(expected: string): Promise<string> {
  requireHumanApproval({ isTTY: process.stdin.isTTY, typed: expected, expected });
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const typed = await rl.question(`Type exactly:\n  ${expected}\n> `);
  rl.close();
  requireHumanApproval({ isTTY: true, typed, expected });
  return typed.trim();
}

async function status(): Promise<void> {
  const ev = await readEvents(db, SLOT);
  const r = replay(ev);
  const s = servingOf(r, SLOT);
  console.log(
    `slot ${SLOT}: serving ${typeof s === "object" ? `${s.model}@${s.version}` : s}${r.slots.get(SLOT)?.killed ? " (kill switch ON)" : ""}`,
  );
  for (const m of r.models)
    console.log(`  ${m.state.padEnd(11)} ${m.model}@${m.version} since ${m.since}`);
  console.log(
    `${String(ev.length)} events; last: ${ev.at(-1)?.kind ?? "none"} by ${ev.at(-1)?.actor ?? "-"} — ${ev.at(-1)?.reason ?? ""}`,
  );
}

/**
 * D-179 — the evidence for the model a restore would put back, printed.
 * @param restore the restore event about to be appended
 * @returns true when the restore may go ahead (also when it would put no model back)
 */
async function restoreAllowed(restore: LifecycleEvent): Promise<boolean> {
  const data = await loadShadowData(db, SLOT);
  const after = servingOf(replay([...data.events, restore]), SLOT);
  if (typeof after !== "object") {
    console.log(
      "A restore would put no model back: the slot would still serve the market consensus.",
    );
    return true;
  }
  const r = restoreReadiness({ ...data, opts: { seed: 20261120, resamples: 2000 } }, after);
  console.log(readinessText(r));
  return r.ready;
}

/** `restore-check`: the D-179 evidence as it stands, nothing written. */
async function restoreCheck(): Promise<void> {
  const events = await readEvents(db, SLOT);
  const pending = { slot: SLOT, kind: "restore" as const, actor: "restore-check", reason: "check" };
  const e = command(
    events,
    { ...pending, approval: { by: "pending", statement: "pending" } },
    SERVABLE,
  );
  await restoreAllowed(e);
  // The shadow models on the same three checks, for comparison only: a
  // restore never serves them, and a model reaches production by `promote`.
  const data = await loadShadowData(db, SLOT);
  const input = { ...data, opts: { seed: 20261120, resamples: 2000 } };
  for (const m of replay(data.events).models.filter((x) => x.state === "shadow")) {
    const r = restoreReadiness(input, { model: m.model, version: m.version });
    if (r.byDecision.every((d) => d.games === 0)) {
      console.log(
        `For comparison only, shadow model ${m.model}@${m.version}: no scored live record yet.`,
      );
      continue;
    }
    console.log(readinessText(r, true));
  }
}

async function main(): Promise<void> {
  const kind = process.argv[2] ?? "status";
  if (kind === "status") return status();
  if (kind === "restore-check") return restoreCheck();
  if (!KINDS.includes(kind as EventKind))
    throw new Error(`unknown command ${kind}; one of status, restore-check, ${KINDS.join(", ")}`);
  const i: CommandInput = {
    slot: SLOT,
    kind: kind as EventKind,
    actor: arg("actor", ""),
    reason: arg("reason", ""),
  };
  for (const k of ["model", "version", "evidence", "frozenHash"] as const) {
    const v = arg(k, "");
    if (v) i[k] = v;
  }
  if (kind === "promote" || kind === "restore") {
    // validate the transition before asking anyone to approve it
    const pending = command(
      await readEvents(db, SLOT),
      { ...i, approval: { by: i.actor || "pending", statement: "pending" } },
      SERVABLE,
    );
    if (kind === "restore" && !(await restoreAllowed(pending)))
      throw new Error(
        "restore refused (D-179): the model it would put back does not pass the checks above. Nothing was written; the slot keeps serving the market consensus.",
      );
  }
  if (kind === "promote")
    i.approval = {
      by: i.actor,
      statement: await typedApproval(promotionStatement(i.model ?? "", i.version ?? "", SLOT)),
    };
  if (kind === "restore")
    i.approval = { by: i.actor, statement: await typedApproval(restoreStatement(SLOT)) };
  const e = await appendEvent(db, i);
  console.log(`recorded: ${e.kind} ${e.model ?? ""}@${e.version ?? ""} by ${e.actor}`);
  if (kind === "kill")
    console.log(
      "CRITICAL: kill switch ON — the slot serves the market consensus within 60 seconds; /api/ops/alerts is critical until restored.",
    );
  await status();
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
