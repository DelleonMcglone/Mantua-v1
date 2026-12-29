import type { Intent } from "./chat-intent.ts";

/**
 * A dock submission made while the analyst thread is already open and that
 * is itself a research question (or free text) continues that thread: it is
 * appended to the open conversation, never turned into a new route.
 *
 * This used to be decided only for signed-in users. A logged-out visitor's
 * second question re-routed instead; the open panel had already seeded
 * itself once, so nothing happened — the symptom was "submit does nothing,
 * output stays on the last answer".
 */
export function continuesAnalystThread(
  routeKind: string,
  intent: Pick<Intent, "kind"> | null,
): boolean {
  return routeKind === "analyze" && (intent === null || intent.kind === "analyze");
}

/** Asked, not ordered: a question word first, or a question mark last. */
const QUESTION_RE =
  /^(?:(?:hey|hi|ok|okay|so|and|please)[\s,]+)*(?:what|which|when|who|where|how|is|are|any|do|does|did|will|can|could|has|have)\b|\?\s*$/i;

/**
 * "Which NFL games are next?" names a page the app can open, but it is a
 * question: it gets an answer in the conversation, with the page opened
 * behind it. "Show NFL games" is an order, and only opens the page.
 */
export function answersWhileBrowsing(text: string, intent: Pick<Intent, "kind"> | null): boolean {
  return (
    (intent?.kind === "market" || intent?.kind === "discover") && QUESTION_RE.test(text.trim())
  );
}
