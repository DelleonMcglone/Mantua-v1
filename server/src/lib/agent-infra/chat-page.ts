/**
 * What the two customer chats on the shared loop have in common: events go
 * out to the page while the loop runs, and some words in an answer need no
 * tool result behind them.
 */
import { waitUntil } from "@vercel/functions";
import type { DB } from "../../db/client.ts";
import { recordActivity } from "../ops-activity.ts";
import { KNOWN_TEAM_NAMES } from "../sports/nfl-team-words.ts";
import { logWithheld, type WithheldTool } from "./withholding.ts";

/** A push queue read as an async iterator: the loop runs while its events go out. */
export class EventQueue<E> {
  private readonly items: E[] = [];
  private wake: (() => void) | null = null;
  private ended = false;
  push(e: E): void {
    this.items.push(e);
    this.wake?.();
  }
  end(): void {
    this.ended = true;
    this.wake?.();
  }
  async *read(): AsyncGenerator<E> {
    for (;;) {
      const next = this.items.shift();
      if (next !== undefined) yield next;
      else if (this.ended) return;
      else
        await new Promise<void>((resolve) => {
          this.wake = resolve;
        });
    }
  }
}

const DAY_MS = 86_400_000;
/** The days a read was asked for, when they are this week's or last week's: "last night" is a date the reader did not write. */
export const daysAsked = (input: unknown, now: number): string[] =>
  Object.values(input !== null && typeof input === "object" ? input : {}).filter(
    (v): v is string =>
      typeof v === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(v) &&
      Math.abs(Date.parse(v) - now) <= 8 * DAY_MS,
  );

/** Names Mantua itself uses, which no result has to hold. */
export const OWN_WORDS = [
  ...KNOWN_TEAM_NAMES,
  "Sports Agent",
  "National Weather Service",
  "US National Weather Service",
  "Prediction Market",
  "NFL",
  "NBA",
  "WNBA",
  "MLB",
  "NHL",
  "MLS",
];

const CHATS = {
  home_chat: { key: "", title: "The home chat runs on the agent infrastructure" },
  sports_agent: { key: "agent-", title: "The Sports Agent runs on the agent infrastructure" },
} as const;

/** The log line of a turn, and one line a day on /ops/events that the gate is at work in this chat. */
export function recordWithheld(db: DB, chat: keyof typeof CHATS) {
  return (withheld: readonly WithheldTool[], now: number): void => {
    logWithheld(chat, withheld);
    if (withheld.length === 0) return;
    waitUntil(
      recordActivity(
        db,
        {
          about: "chat-withholding",
          key: `${CHATS[chat].key}${new Date(now).toISOString().slice(0, 10)}`,
          title: CHATS[chat].title,
          happened: ["a customer's question read data that is not cleared for an AI model"],
          affects: ["nothing: the results were shown to the customer on the page"],
          mantuaDid: [
            "did not send those results to the model; each turn has a log line with its tools and sources",
          ],
        },
        now,
      ),
    );
  };
}
