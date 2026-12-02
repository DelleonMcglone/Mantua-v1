/**
 * Task 030 — the only shapes a research agent may return, validated with
 * zod. Anything else is rejected whole. Findings: claim, type, citations
 * (record id and a verbatim excerpt) and an optional retraction of an
 * earlier finding. Summaries: sentences, each with the finding ids it
 * cites.
 */

import { z } from "zod";
import { FINDING_TYPES } from "../types.ts";

export const proposalSchema = z
  .object({
    claim: z.string().min(1).max(400),
    type: z.enum(FINDING_TYPES),
    citations: z
      .array(
        z
          .object({ recordId: z.string().min(1).max(200), excerpt: z.string().min(1).max(300) })
          .strict(),
      )
      .min(1)
      .max(5),
    retracts: z.string().min(1).max(80).nullable().optional(),
  })
  .strict();
export type Proposal = z.infer<typeof proposalSchema>;

export const findingsOutputSchema = z
  .object({ findings: z.array(proposalSchema).max(60) })
  .strict();
export type FindingsOutput = z.infer<typeof findingsOutputSchema>;

export const summaryOutputSchema = z
  .object({
    sentences: z
      .array(
        z
          .object({
            text: z.string().min(1).max(400),
            findingIds: z.array(z.string().min(1).max(80)).min(1).max(25),
          })
          .strict(),
      )
      .max(40),
  })
  .strict();
export type SummaryOutput = z.infer<typeof summaryOutputSchema>;

/**
 * @param text the agent's final text
 * @returns the JSON object it holds (the text, or its first fenced block), or null
 */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = (fenced?.[1] ?? text).trim();
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
}
