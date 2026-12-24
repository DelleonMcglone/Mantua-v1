/**
 * What the tool loop answers in place of a tool call it does not run. The
 * loop writes these itself, before any tool is reached, and they hold no
 * source data, so the model may read them even for a tool whose results it
 * may not. They are told from a tool's own errors by their whole text: the
 * result of a tool that ran always carries a result id and never equals one.
 */

export const REFUSALS = {
  input: "invalid input",
  limit: "tool-call limit reached",
  unauthorized: "action not authorized",
  rewriting: "actions are not available while an answer is rewritten",
  time: "no time is left in this request, so the call was not made",
} as const;

/** @returns the content of the result block that refuses a call */
export const refusalContent = (reason: string): string => JSON.stringify({ error: reason });
export const noSuchTool = (name: string): string => `no tool ${name}`;

const FIXED: ReadonlySet<unknown> = new Set(Object.values(REFUSALS).map(refusalContent));

/**
 * @param tool the name in the call this result answers, which the request already holds
 * @returns whether the content is, to the letter, one the loop writes
 */
export const isLoopRefusal = (content: unknown, tool: string): boolean =>
  FIXED.has(content) || content === refusalContent(noSuchTool(tool));
