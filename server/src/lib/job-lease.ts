import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { RequestHandler } from "express";
import type { DB } from "../db/client.ts";
import { jobLeases } from "../db/schema/job-leases.ts";
import { logger } from "./logger.ts";

/**
 * Track A2 — a named lease so two runs of one job never overlap: the daily
 * resolution cron, the `resolution-backfill` workflow and the manual
 * override all take the "resolution" lease. A row lease, not a Postgres
 * advisory lock: the pool goes through Neon's pooler, where a session lock
 * is not tied to one caller, and a sweep makes chain calls too long to hold
 * a transaction open for.
 */
export interface LeaseStore {
  /** Take the lease if free or expired; true when this holder now has it. */
  acquire(name: string, holder: string, now: Date, ttlMs: number): Promise<boolean>;
  /** Give it back, only if this holder still has it. */
  release(name: string, holder: string): Promise<void>;
  /** Review F-9 — extend the lease if this holder still has it; false when
   *  it was lost (expired and taken by another holder). */
  renew?(name: string, holder: string, now: Date, ttlMs: number): Promise<boolean>;
}

export function drizzleLeaseStore(db: DB): LeaseStore {
  return {
    async acquire(name, holder, now, ttlMs) {
      const expiresAt = new Date(now.getTime() + ttlMs);
      const rows = await db
        .insert(jobLeases)
        .values({ name, holder, acquiredAt: now, expiresAt })
        .onConflictDoUpdate({
          target: jobLeases.name,
          set: { holder, acquiredAt: now, expiresAt },
          setWhere: sql`${jobLeases.expiresAt} < ${now}`,
        })
        .returning({ holder: jobLeases.holder });
      return rows.length === 1 && rows[0]?.holder === holder;
    },
    async release(name, holder) {
      await db.delete(jobLeases).where(and(eq(jobLeases.name, name), eq(jobLeases.holder, holder)));
    },
    async renew(name, holder, now, ttlMs) {
      const rows = await db
        .update(jobLeases)
        .set({ expiresAt: new Date(now.getTime() + ttlMs) })
        .where(and(eq(jobLeases.name, name), eq(jobLeases.holder, holder)))
        .returning({ holder: jobLeases.holder });
      return rows.length === 1;
    },
  };
}

/** The one lease every settlement path shares. Ten minutes: twice the
 *  300 s function limit, so a crashed sweep frees the job soon after. */
export const RESOLUTION_LEASE = { name: "resolution", ttlMs: 10 * 60_000 } as const;

export interface LeaseOptions {
  name: string;
  ttlMs: number;
  store: () => LeaseStore;
  now?: () => Date;
}

/**
 * Express guard: 409 `JOB_BUSY` when another run holds the lease, 503 when
 * the lease cannot be read (fail closed: a sweep that cannot prove it is
 * alone does not run). Released when the response finishes or the
 * connection closes, whichever comes first.
 */
export function withJobLease(opts: LeaseOptions): RequestHandler {
  return (_req, res, next) => {
    const holder = randomUUID();
    const store = opts.store();
    const now = opts.now ?? (() => new Date());
    store.acquire(opts.name, holder, now(), opts.ttlMs).then(
      (ok) => {
        if (!ok) {
          logger.warn({ job: opts.name }, "job lease busy; another run holds it");
          res.status(409).json({
            error: `Another ${opts.name} run is in progress.`,
            code: "JOB_BUSY",
          });
          return;
        }
        let released = false;
        const release = () => {
          if (released) return;
          released = true;
          store.release(opts.name, holder).catch((err: unknown) => {
            logger.error(
              { err, job: opts.name },
              "job lease release failed; it expires on its own",
            );
          });
        };
        // Review F-14: release only when the response is sent. A client that
        // disconnects (`curl -m 280`) closes the socket while the handler is
        // still working; releasing then would let a second run overlap this
        // one. A run whose response never finishes keeps the lease until
        // its TTL, which errs toward waiting.
        res.on("finish", release);
        next();
      },
      (err: unknown) => {
        logger.error({ err, job: opts.name }, "job lease unavailable; refusing to run");
        res.status(503).json({
          error: `Could not take the ${opts.name} lease.`,
          code: "JOB_LEASE_UNAVAILABLE",
        });
      },
    );
  };
}
