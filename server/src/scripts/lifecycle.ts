/**
 * Task 010 — the lifecycle commands (docs/runbook-shadow-mode.md).
 *
 *   npm run lifecycle -w @mantua/server -- status
 *   npm run lifecycle -w @mantua/server -- register|enter-shadow|retire model=<m> version=<v> actor=<who> reason="<why>" [frozenHash=<h>]
 *   npm run lifecycle -w @mantua/server -- promote model=<m> version=<v> actor=<who> reason="<why>" evidence=<report id>
 *   npm run lifecycle -w @mantua/server -- rollback|kill actor=<who> reason="<why>"
 *   npm run lifecycle -w @mantua/server -- restore actor=<who> reason="<why>"
 *
 * Every command appends one event to the lifecycle log (refused, and
 * nothing written, if the transition is invalid). `promote` and `restore`
 * need the owner at an interactive terminal typing the exact approval
 * statement: an agent can prepare the evidence but cannot approve. `kill`
 * falls back to market consensus at once (the serving path rereads within
 * 60 seconds) and the ops alerts turn critical. Slot: nfl-win-probability.
 */

import { createInterface } from "node:readline/promises";
import { db } from "../db/client.ts";
import {
  promotionStatement,
  requireHumanApproval,
  restoreStatement,
} from "../lib/lifecycle/approval.ts";
import { command, type CommandInput } from "../lib/lifecycle/commands.ts";
import { replay, servingOf } from "../lib/lifecycle/events.ts";
import { SLOT } from "../lib/lifecycle/slot-read.ts";
import { appendEvent, readEvents, SERVABLE } from "../lib/lifecycle/store.ts";
import type { EventKind } from "../lib/lifecycle/types.ts";
import { errorText } from "../lib/error-text.ts";
import { arg } from "./odds-shared.ts";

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

async function main(): Promise<void> {
  const kind = process.argv[2] ?? "status";
  if (kind === "status") return status();
  if (!KINDS.includes(kind as EventKind))
    throw new Error(`unknown command ${kind}; one of status, ${KINDS.join(", ")}`);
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
  if (kind === "promote" || kind === "restore")
    // validate the transition before asking anyone to approve it
    command(
      await readEvents(db, SLOT),
      { ...i, approval: { by: i.actor || "pending", statement: "pending" } },
      SERVABLE,
    );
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
