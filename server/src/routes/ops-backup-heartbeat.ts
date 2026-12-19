/**
 * D-191 addendum item 7 — where a finished database backup reports in.
 *
 * The db-backup workflow posts here after it has stored a backup and read
 * its size back (`ok: true`), or when a run failed (`ok: false`). The
 * record is the dead-man's switch behind the `db_backup_missed` alert
 * (`lib/alerts.ts`): a backup that never ran posts nothing, and 26 hours
 * of nothing pages. The check runs here, not in GitHub Actions, so an
 * Actions outage or billing block cannot silence it.
 *
 * Guarded like the crons (Bearer CRON_SECRET). It stores object names,
 * a size and a digest: nothing from inside a backup.
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { DB_BACKUP_HEARTBEAT, recordHeartbeat } from "../lib/ops/heartbeat.ts";
import { requireCronSecret } from "../middleware/cron-auth.ts";

const KEY = /^(daily|weekly|monthly)\/mantua-[0-9TZ]{16}(-[A-Za-z0-9]{1,40})?\.dump\.age$/;

export const backupReportSchema = z
  .object({
    ok: z.boolean(),
    keys: z.array(z.string().regex(KEY)).max(3).default([]),
    bytes: z.number().int().nonnegative().optional(),
    sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    run: z.string().max(64).optional(),
  })
  // A success names what was stored: at least the daily copy.
  .refine((r) => !r.ok || (r.keys.some((k) => k.startsWith("daily/")) && r.bytes !== undefined), {
    message: "a stored backup must name its daily object and its size",
  });

export interface BackupHeartbeatDeps {
  record: (ok: boolean, detail: unknown) => Promise<void>;
}

export function createBackupHeartbeatRouter(
  deps: BackupHeartbeatDeps = {
    record: (ok, detail) => recordHeartbeat(db, DB_BACKUP_HEARTBEAT, ok, detail),
  },
): Router {
  const router = Router();
  router.post(
    "/api/ops/backup-heartbeat",
    requireCronSecret,
    async (req: Request, res: Response) => {
      const parsed = backupReportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: "invalid backup report" });
        return;
      }
      try {
        await deps.record(parsed.data.ok, parsed.data);
        res.json({ ok: true, recorded: parsed.data.ok ? "stored" : "failed" });
      } catch (err) {
        logger.error({ err }, "backup heartbeat: write failed");
        res.status(500).json({ ok: false, error: "the report was not recorded" });
      }
    },
  );
  return router;
}

export const backupHeartbeatRouter = createBackupHeartbeatRouter();
