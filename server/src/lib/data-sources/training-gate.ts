/**
 * D-191 E-2: a model may be fitted on a source only where the data rights
 * registry authorizes `model_training` for it. The registry is the policy
 * source; a switch that turns a recorder on does not override it.
 *
 * ESPN is `suspended` for model training (founder, 2026-12-19), so the two
 * shadow recorders that rate teams from stored ESPN results do not run:
 * the per-league schedule Elo (EXP-033, EXP-034) and the NFL shadow Elo
 * (EXP-028). Nothing they recorded is deleted or rewritten, no forecast is
 * reconstructed for the games missed, and the promotion criteria are
 * untouched. The interruption is EXP-039 in the experiment registry.
 */
import { logger } from "../logger.ts";
import { permissionFor } from "./rights-registry.ts";

const reported = new Set<string>();

/** True when every source the model is fitted on is authorized for training. */
export function mayTrainOn(model: string, sources: readonly string[]): boolean {
  const denied = sources.filter((s) => permissionFor(s, "model_training") !== "authorized");
  if (denied.length === 0) return true;
  if (!reported.has(model)) {
    reported.add(model);
    logger.warn(
      {
        model,
        sources: denied,
        permissions: denied.map((s) => permissionFor(s, "model_training")),
      },
      "model training not run: the data rights registry does not authorize these sources",
    );
  }
  return false;
}

/** The stored results both shadow Elo recorders are fitted on. */
export const SHADOW_ELO_TRAINING_SOURCES = ["espn-site-api"] as const;
