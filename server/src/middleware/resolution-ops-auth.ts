import { env } from "../env.ts";
import { logger } from "../lib/logger.ts";
import { opsAuthGuard } from "./ops-auth-core.ts";
import { secretsEqual } from "./cron-auth.ts";

/**
 * Track A1 — the key a settlement-changing resolution route accepts, or
 * undefined (route disabled) when it is unset or equal to the cron secret.
 * The cron secret is held by cron-job.org and GitHub Actions; a key that
 * can pick a market's winner must not be the same string.
 */
export function resolutionOpsKey(
  key: string | undefined,
  cronSecret: string | undefined,
): string | undefined {
  if (!key) return undefined;
  if (cronSecret && secretsEqual(key, cronSecret)) return undefined;
  return key;
}

/** Guard for `POST /api/ops/resolution/hold|release|override`. */
export const requireResolutionOpsKey = opsAuthGuard(
  () => {
    const key = resolutionOpsKey(env.RESOLUTION_OPS_KEY, env.CRON_SECRET);
    if (env.RESOLUTION_OPS_KEY && !key) {
      logger.error("RESOLUTION_OPS_KEY equals CRON_SECRET; resolution ops routes disabled");
    }
    return key;
  },
  () => {
    logger.warn("resolution ops auth rejected");
  },
);
