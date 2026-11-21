/**
 * Task 012 (D-164) — parse a contract's settlement wording into what its
 * YES pays on, the flags that make it more than a plain "team X wins this
 * game", and a template id that is the same for every game written with
 * the same wording. Pure. Never guesses: an unrecognized sentence is
 * returned in `unknown`, an inconsistency in `problems`.
 */

import { createHash } from "node:crypto";
import type { MarketKind } from "./model.ts";
import { recognize, sentences, type Clause, type WordingFlag } from "./wording-clauses.ts";

export type { WordingFlag } from "./wording-clauses.ts";

/** What a contract's YES pays on, in the venue's team aliases. */
export type ContractOutcome =
  | { kind: "winner"; team: string }
  | { kind: "spread"; team: string; minMargin: number; yes: "cover" | "fail" }
  | { kind: "total"; threshold: number; yes: "over" | "under" };

export interface WordingContext {
  marketKind: MarketKind;
  /** The venue's line (spread handicap, total), null for a moneyline. */
  line: number | null;
  homeAlias: string;
  awayAlias: string;
}

export interface ParsedWording {
  unknown: string[];
  problems: string[];
  flags: WordingFlag[];
  /** Outcome label → what that label's YES pays on. */
  outcomes: Partial<Record<string, ContractOutcome>>;
  plain: boolean;
  template: string;
  templateId: string;
}

/** Points needed to clear a half-point line: 1.5 → 2, 24.5 → 25; null for a whole line. */
function clearing(line: number | null): number | null {
  if (line === null || !Number.isFinite(line)) return null;
  const a = Math.abs(line);
  return Math.abs(a - Math.floor(a) - 0.5) < 1e-9 ? Math.floor(a) + 1 : null;
}

function outcomesOf(clauses: readonly Clause[], ctx: WordingContext, problems: string[]) {
  const out: Partial<Record<string, ContractOutcome>> = {};
  const need = clearing(ctx.line);
  if (ctx.marketKind === "moneyline") {
    for (const c of clauses)
      if (c.type === "winner") out[c.team] = { kind: "winner", team: c.team };
    if (!out[ctx.homeAlias] || !out[ctx.awayAlias]) problems.push("outcome_unclear");
  } else if (ctx.marketKind === "spread") {
    const cover = clauses.find((c) => c.type === "spread_cover");
    const other = clauses.find((c) => c.type === "otherwise");
    if (!cover || !other || cover.team === other.team) problems.push("outcome_unclear");
    else {
      const base = { kind: "spread" as const, team: cover.team, minMargin: cover.minMargin };
      out[cover.team] = { ...base, yes: "cover" };
      out[other.team] = { ...base, yes: "fail" };
      if (need === null || need !== cover.minMargin) problems.push("line_mismatch");
    }
  } else {
    const over = clauses.find((c) => c.type === "total_over");
    const under = clauses.find((c) => c.type === "total_under");
    if (!over || !under || over.threshold !== under.threshold) problems.push("outcome_unclear");
    else {
      out.Over = { kind: "total", threshold: over.threshold, yes: "over" };
      out.Under = { kind: "total", threshold: under.threshold, yes: "under" };
      if (need === null || need !== over.threshold) problems.push("line_mismatch");
    }
  }
  const foreign = clauses.some(
    (c) =>
      (ctx.marketKind !== "moneyline" && c.type === "winner") ||
      (ctx.marketKind !== "spread" && (c.type === "spread_cover" || c.type === "otherwise")) ||
      (ctx.marketKind !== "total" && (c.type === "total_over" || c.type === "total_under")),
  );
  if (foreign) problems.push("clause_kind_mismatch");
  return out;
}

/** Team names, dates, times and numbers out; what is left is the wording's shape. */
function templateOf(lines: readonly string[], ctx: WordingContext): string {
  const team = (s: string, alias: string, tag: string) =>
    s.replace(new RegExp(alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), tag);
  return lines
    .map((s) => team(team(s, ctx.homeAlias, "{HOME}"), ctx.awayAlias, "{AWAY}"))
    .map((s) =>
      s.replace(
        /(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, [A-Z][a-z]+ \d{1,2}, \d{4}/g,
        "{DATE}",
      ),
    )
    .map((s) => s.replace(/\d{1,2}:\d{2} [AP]M/g, "{TIME}").replace(/\d+(?:\.\d+)?/g, "{N}"))
    .join("\n");
}

/**
 * Parse settlement wording.
 * @param raw the venue's wording, verbatim
 * @param ctx the market kind, its line and the two teams' aliases
 * @returns outcomes, flags, unknown sentences, problems and the template id
 */
export function parseWording(raw: string, ctx: WordingContext): ParsedWording {
  const lines = sentences(raw);
  const clauses: Clause[] = [];
  const unknown: string[] = [];
  for (const s of lines) {
    const c = recognize(s, [ctx.homeAlias, ctx.awayAlias]);
    if (c) clauses.push(c);
    else unknown.push(s);
  }
  const problems: string[] = [];
  const outcomes = outcomesOf(clauses, ctx, problems);
  const flags: WordingFlag[] = clauses.flatMap((c) => (c.type === "flag" ? [c.flag] : []));
  if (ctx.marketKind !== "moneyline") {
    flags.push(ctx.marketKind);
    if (!flags.includes("overtime_included")) flags.push("overtime_unstated");
  }
  const template = templateOf(lines, ctx);
  const templateId = createHash("sha256")
    .update(`${ctx.marketKind}\n${template}`)
    .digest("hex")
    .slice(0, 16);
  const plain = unknown.length === 0 && problems.length === 0 && flags.length === 0;
  return { unknown, problems, flags, outcomes, plain, template, templateId };
}
