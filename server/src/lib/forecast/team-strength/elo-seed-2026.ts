/**
 * Task 087 — the 2026 preseason Elo seed for shadow mode (D-134).
 *
 * Provenance: nflverse games.csv (sha256 c0a148e69b5ca392, read 2026-11-03),
 * regular seasons 2022–2025 chained with K 28, home 35, MOV on, each
 * season seeded from the previous one's end ratings regressed toward 1500
 * by carry 0.5; the 2025 end ratings regressed once more give this
 * table. Keys are the canonical catalog abbreviations (JAC, LA, WAS).
 * Generated offline; never recomputed in the request path.
 */
export const ELO_SEED_2026_VERSION = "elo-seed-2026.1";
export const ELO_SEED_2026_PARAMS = { k: 28, home: 35, carry: 0.5, base: 1500, mov: true } as const;
export const ELO_SEED_2026: Readonly<Record<string, number>> = {
  ARI: 1402.1,
  ATL: 1479.7,
  BAL: 1528,
  BUF: 1581.4,
  CAR: 1447.8,
  CHI: 1528.8,
  CIN: 1474.7,
  CLE: 1437.8,
  DAL: 1456.1,
  DEN: 1602.6,
  DET: 1535,
  GB: 1522.8,
  HOU: 1594.2,
  IND: 1470.5,
  JAC: 1581,
  KC: 1475.6,
  LA: 1588,
  LAC: 1535.4,
  LV: 1366.7,
  MIA: 1456,
  MIN: 1548.2,
  NE: 1569,
  NO: 1451.8,
  NYG: 1437.2,
  NYJ: 1378.9,
  PHI: 1545,
  PIT: 1524.6,
  SEA: 1623.9,
  SF: 1553.8,
  TB: 1472.9,
  TEN: 1382.1,
  WAS: 1448.5,
};
