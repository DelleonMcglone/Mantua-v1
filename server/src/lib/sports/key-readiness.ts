/**
 * Key separation (owner, 2026-12-16) — whether the keeper and the seeder
 * hold their on-chain roles. Pure; `scripts/markets-key-check.ts` feeds
 * it chain reads.
 */

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export interface KeyRoleInput {
  /** Address derived from KEEPER_PRIVATE_KEY; null when unset. */
  keeperKey: string | null;
  /** SEEDER_ADDRESS; null when unset. */
  seederAddress: string | null;
  /** Circle's address for SEEDER_WALLET_ID; null when unset or unknown. */
  seederCircleAddress: string | null;
  registryKeeper: string;
  registryOperator: string;
  registryPendingOperator: string;
}

export function keyReadiness(i: KeyRoleInput): {
  keeperReady: boolean;
  seederReady: boolean;
  next: string[];
} {
  const next: string[] = [];
  const keeperReady = i.keeperKey !== null && same(i.keeperKey, i.registryKeeper);
  if (i.keeperKey === null) next.push("set KEEPER_PRIVATE_KEY");
  else if (!keeperReady) next.push(`operator calls setKeeper(${i.keeperKey}) on the registry`);

  let seederReady = false;
  if (i.seederAddress === null) next.push("set SEEDER_WALLET_ID and SEEDER_ADDRESS");
  else if (i.seederCircleAddress === null) next.push("SEEDER_WALLET_ID has no Circle wallet");
  else if (!same(i.seederAddress, i.seederCircleAddress)) {
    next.push("SEEDER_ADDRESS is not the Circle wallet's address");
  } else if (same(i.registryOperator, i.seederAddress)) seederReady = true;
  else if (same(i.registryPendingOperator, i.seederAddress)) {
    next.push("seeder accepts: npm run markets:accept-registry-operator");
  } else next.push(`operator calls proposeOperator(${i.seederAddress}) on the registry`);
  return { keeperReady, seederReady, next };
}
