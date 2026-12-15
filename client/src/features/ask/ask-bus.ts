import type { AskView } from "./ask-state.ts";

/**
 * What the user sends reaches a conversation that may still be loading:
 * the panels are separate chunks, fetched the first time the assistant is
 * opened. A message for a conversation that is not listening yet waits
 * here and is delivered, in order, once it is.
 */
type Deliver = (text: string, spoken: boolean) => void;

const listeners: Partial<Record<AskView, Deliver>> = {};
const waiting: Record<AskView, { text: string; spoken: boolean }[]> = { analyze: [], agent: [] };

export function sendToAsk(view: AskView, text: string, spoken = false): void {
  const deliver = listeners[view];
  if (deliver) deliver(text, spoken);
  else waiting[view].push({ text, spoken });
}

/** A conversation is on screen and listening. Returns the unsubscribe. */
export function askReady(view: AskView, deliver: Deliver): () => void {
  listeners[view] = deliver;
  for (const m of waiting[view].splice(0)) deliver(m.text, m.spoken);
  return () => {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- two fixed keys
    if (listeners[view] === deliver) delete listeners[view];
  };
}

/** Forget what was waiting for a conversation that will not open (sign-out). */
export function dropWaiting(view: AskView): void {
  waiting[view].length = 0;
}
