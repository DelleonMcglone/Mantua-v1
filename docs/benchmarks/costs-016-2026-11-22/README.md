# Costs report — first run (Task 016, 2026-11-22)

`costs-report.md`, `costs-report.json` and `hurdle-polymarket.svg` come
from `npm run costs:report -w @mantua/server` against the **local
database**. It is not production.

- **Hurdle table:** real. It needs only the committed fee schedule. On
  Polymarket the fee alone needs up to 1.25 points of edge over the fill
  price, at 50¢, and 0.24 points at 5¢ or 95¢. A book's spread and impact
  come on top and are in each EV result's hurdle note.
- **Delay:** not measured here, so it is zero in the table. The local
  database has no stored top-of-book history.
- **Cost accuracy:** not measured here for the same reason. Run the
  read-only `costs-report` workflow on production, where the feed has
  stored books since 2026-11-21.
- **EV backtest with costs:** `ev:backtest` now runs twice, before and
  after costs, and reports how many "positive" results remain. There are
  no settled contracts with stored books yet, so both counts are zero.
