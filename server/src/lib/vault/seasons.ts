/**
 * Task 007 — the historical vault and the guards around it.
 *
 * The vault is 2006–2009 (owner approval 2026-11-18): the only seasons
 * with a market that no earlier task ever loaded. Vault rows are invisible
 * to every data reader unless it holds a `VaultAccess`, which only
 * `openVault` (access.ts) mints, after checking the committed evaluation
 * plan and logging the opening. Training is stricter: no code may fit,
 * tune or calibrate on a vault season, with or without access
 * (`assertTrainable`). Training windows are described by a `TrainPlan`:
 * a rolling window from a first season (walk-forward) or one fixed window
 * (the vault's frozen fit on 2001–2005). Pure, apart from the private
 * registry of minted access objects.
 */

export const VAULT_SEASONS: readonly number[] = Object.freeze([2006, 2007, 2008, 2009]);

export const isVaultSeason = (season: number): boolean => VAULT_SEASONS.includes(season);

/** Proof that the vault was opened under the committed plan; created only by `openVault`. */
export interface VaultAccess {
  readonly planId: string;
  readonly openedAt: string;
  /** Log the end of the evaluation (or of a run that failed). */
  complete(note: string): void;
}

const minted = new WeakSet<object>();

/** For access.ts only: register a freshly opened access object. */
export function issueAccess(a: VaultAccess): VaultAccess {
  minted.add(a);
  return a;
}

const valid = (a: VaultAccess | undefined): boolean => a !== undefined && minted.has(a);

/** Whether a reader may see a row of this season. */
export const visibleSeason = (season: number, access?: VaultAccess): boolean =>
  !isVaultSeason(season) || valid(access);

/**
 * Refuse an explicit request for vault seasons without access.
 * @param seasons the seasons a reader was asked for
 */
export function requireSeasons(seasons: Iterable<number>, access?: VaultAccess): void {
  const vault = [...seasons].filter(isVaultSeason);
  if (vault.length && !valid(access))
    throw new Error(`vault seasons ${vault.join(", ")} requested without vault access (Task 007)`);
}

/**
 * Refuse training, tuning or calibration on any vault season, always.
 * @param where the caller, for the error message
 */
export function assertTrainable(
  seasons: Iterable<number>,
  where: string,
  _access?: VaultAccess,
): void {
  const vault = [...seasons].filter(isVaultSeason);
  if (vault.length)
    throw new Error(
      `${where}: vault seasons ${vault.join(", ")} cannot be used for training (Task 007)`,
    );
}

/** A rolling window from a first season, or one fixed set of training seasons. */
export type TrainPlan = number | { readonly fixed: readonly number[] };

/**
 * The training seasons for a test season.
 * @returns first … test − 1 for a rolling plan; the fixed window otherwise
 */
export function trainFor(test: number, plan: TrainPlan): number[] {
  if (typeof plan === "number") {
    if (test <= plan) throw new Error(`no training season before ${String(test)}`);
    const seasons = Array.from({ length: test - plan }, (_, i) => plan + i);
    assertTrainable(seasons, `training for ${String(test)}`);
    return seasons;
  }
  if (plan.fixed.some((s) => s >= test))
    throw new Error(`fixed training seasons must precede the test season ${String(test)}`);
  assertTrainable(plan.fixed, `training for ${String(test)}`);
  return [...plan.fixed];
}
