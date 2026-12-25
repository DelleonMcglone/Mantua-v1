import { sql } from "drizzle-orm";
import { check, index, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

/**
 * Migration 0094 — one row per question a signed-out visitor asks the home
 * chat. Holds no text, account or IP address: both keys are hashes. Written
 * and pruned by `lib/guest-access/meter.ts`.
 */
export const guestQuestions = pgTable(
  "guest_questions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    /** Hash of the browser's random cookie, or of its network when it sends none. */
    guestKey: varchar("guest_key", { length: 68 }).notNull(),
    /** Keyed hash of the network address, for the per-network ceiling. */
    networkKey: varchar("network_key", { length: 64 }).notNull(),
    /** "held" (being answered) | "answered" | "abandoned" (the visitor left) | "failed". */
    state: varchar("state", { length: 10 }).notNull().default("held"),
    askedAt: timestamp("asked_at", { withTimezone: true }).notNull().defaultNow(),
    settledAt: timestamp("settled_at", { withTimezone: true }),
  },
  (t) => [
    index("guest_questions_guest_idx").on(t.guestKey, t.askedAt),
    index("guest_questions_asked_idx").on(t.askedAt),
    check("guest_questions_state", sql`state IN ('held', 'answered', 'abandoned', 'failed')`),
    check("guest_questions_settled", sql`(state = 'held') = (settled_at IS NULL)`),
  ],
);
