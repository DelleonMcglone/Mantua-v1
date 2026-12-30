/**
 * Task 014 — which probability EV may use: an approved signal from the
 * Task 011 eligibility list (`docs/benchmarks/gate-011-2026-11-21/
 * eligibility.json`, D-163) for this decision time and segment, otherwise
 * the market consensus, reported as "no approved signal". The consensus is
 * the baseline every signal is judged against, never an approved signal
 * itself. A list that cannot be read fails closed: no approved signal.
 */

import { readFileSync } from "node:fs";
import { z } from "zod";
import { ELIGIBILITY_SCHEMA } from "../gate/eligibility.ts";
import type { Probability } from "./evaluate.ts";

export type Decision = "early" | "kickoff − 24 h" | "kickoff − 1 h" | "in play";

export interface EligibilityEntry {
  signal: string;
  decision: string;
  status: string;
  segments: string[];
  version?: string;
}
export type Eligibility = readonly EligibilityEntry[];

export const ELIGIBILITY_URL = new URL(
  "../../../../docs/benchmarks/gate-011-2026-11-21/eligibility.json",
  import.meta.url,
);
const BASELINE = "market consensus";

/**
 * The eligibility list's decision time for an as_of.
 * @param asOf unix ms
 * @param kickoffMs the canonical kickoff
 */
export function decisionOf(asOf: number, kickoffMs: number): Decision {
  const h = (kickoffMs - asOf) / 3_600_000;
  if (h <= 0) return "in play";
  if (h <= 1) return "kickoff − 1 h";
  if (h <= 24) return "kickoff − 24 h";
  return "early";
}

/**
 * The committed eligibility list; an empty list when it cannot be read.
 * @param url where the list is (injectable for tests)
 */
export function readEligibility(url: URL = ELIGIBILITY_URL): Eligibility {
  try {
    return parseEligibility(JSON.parse(readFileSync(url, "utf8")));
  } catch {
    return [];
  }
}

/**
 * The approved model signal covering this decision and segment, or null.
 * @param list the eligibility list
 * @param decision the decision time
 * @param segment the game's segment
 */
export function approvedSignal(
  list: Eligibility,
  decision: Decision,
  segment: string,
): EligibilityEntry | null {
  const matches = list.filter(
    (e) =>
      e.status === "approved" &&
      e.signal.trim() !== "" &&
      e.version?.trim() &&
      e.signal !== BASELINE &&
      (e.decision === decision || e.decision === "every decision time") &&
      (e.segments.includes("all") || e.segments.includes(segment)),
  );
  return matches.length === 1 ? matches[0] : null;
}

/** @returns how many model signals the list approves; the consensus every model is judged against is not one */
export const approvedModelSignals = (list: Eligibility): number =>
  list.filter((e) => e.status === "approved" && e.signal !== BASELINE).length;

const name = z
  .string()
  .min(1)
  .refine((s) => s === s.trim());
const documentSchema = z.object({
  schema: z.literal(ELIGIBILITY_SCHEMA),
  approvedModels: z.number().int().nonnegative(),
  signals: z.array(
    z.object({
      signal: name,
      version: name,
      decision: name,
      segments: z.array(name),
      status: z.enum(["approved", "not approved", "interim"]),
      integrity: name,
      vaultVerdict: z.string().nullable(),
      kind: name,
    }),
  ),
});

export function parseEligibility(input: unknown): Eligibility {
  const parsed = documentSchema.safeParse(input);
  if (!parsed.success) return [];
  const { signals, approvedModels } = parsed.data;
  const approved = signals.filter((e) => e.status === "approved" && e.signal !== BASELINE);
  if (
    approved.length !== approvedModels ||
    approved.some(
      (e) =>
        e.integrity !== "clean" ||
        e.vaultVerdict !== "adds information beyond market" ||
        e.kind === "market" ||
        e.kind.startsWith("synthesis (market only)") ||
        !e.segments.length,
    )
  )
    return [];
  return signals;
}

const probability = (x: number) => Number.isFinite(x) && x >= 0 && x <= 1;

// A loader cannot confer eligibility on its own output.
export async function eligibleProbability(
  list: Eligibility,
  gameId: string,
  kickoff: number,
  asOf: number,
  load?: (signal: string, gameId: string, asOf: number) => Promise<Probability | null>,
): Promise<Probability | null> {
  if (!load || !Number.isSafeInteger(asOf) || !Number.isSafeInteger(kickoff) || asOf >= kickoff)
    return null;
  const entry = approvedSignal(list, decisionOf(asOf, kickoff), "all");
  if (!entry) return null;
  const p = await load(entry.signal, gameId, asOf);
  if (
    p?.source !== "signal" ||
    p.signal !== entry.signal ||
    p.version !== entry.version ||
    !z.literal(true).safeParse(p.evidence).success ||
    !Number.isSafeInteger(p.asOf) ||
    p.asOf > asOf ||
    decisionOf(p.asOf, kickoff) !== decisionOf(asOf, kickoff) ||
    !probability(p.pHome) ||
    !Array.isArray(p.samples) ||
    !p.samples.length ||
    !p.samples.every(probability)
  )
    return null;
  return { ...p, samples: [...p.samples] };
}

/** Matches the versioned identity emitted by trade-quality/facts-read. */
export function approvedIdentities(list: Eligibility): string[] {
  return [
    ...new Set(
      list.flatMap((e) =>
        e.status === "approved" && e.signal !== BASELINE && e.version?.trim()
          ? [`${e.signal}@${e.version}`]
          : [],
      ),
    ),
  ];
}
