# SIMULATED — historical replay — simulation settings v1 — run 45414560381

Period 2026-11-17T14:30:50.377Z to 2026-11-24T14:30:50.377Z; replay config v1, seed 20261127; account `replay-1-20261127` in a shadow ledger that was rolled back (nothing kept).

Orders requested 120, planned 31; states: expired 6, cancelled 24, filled 1. Fills: 2.

Skipped before placement (each order's spec and book are read as of its own time):

| Reason           | Orders |
| ---------------- | ------ |
| no_contracts     | 0      |
| no_spec          | 86     |
| tick_unknown     | 0      |
| no_book          | 0      |
| one_sided_book   | 3      |
| limit_below_tick | 0      |

## Optimism check

Verdict: **too few fills with evidence (1 of the 30 needed)**. Advantage is the paper fill's edge over what the book and trades showed shortly after, per contract (positive: paper was better than the evidence supports).

| Group                   | Fills | With evidence | Mean advantage / contract | Resting fills unsupported |
| ----------------------- | ----- | ------------- | ------------------------- | ------------------------- |
| all                     | 2     | 1             | -0.06                     | 1                         |
| order type: limit_cross | 1     | 0             | —                         | 0                         |
| order type: resting     | 1     | 1             | -0.06                     | 1                         |
| venue: polymarket       | 2     | 1             | -0.06                     | 1                         |
| size: 100–1000          | 1     | 0             | —                         | 0                         |
| size: 10–100            | 1     | 1             | -0.06                     | 1                         |
| liquidity: adequate     | 1     | 0             | —                         | 0                         |
| liquidity: thin         | 1     | 1             | -0.06                     | 1                         |

Season P&L on the replay account (Task 023, simulated): replay-1-20261127 0.14364; final no. Risk status (Task 026): 0 responses on, 0 breaches.
