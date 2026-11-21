# EV bias backtest — first run (Task 014, 2026-11-21)

`ev-backtest.json` and `ev-backtest.md` come from
`npm run ev:backtest -w @mantua/server` against the **local scratch
database**. That database held the live Polymarket feed of 2026-11-21
(books, specs) and the upcoming games' consensus. It is not production.

**Result: no entries.** The backtest needs a settled contract that also has
a book Mantua stored at a decision time (kickoff − 24 h or − 1 h). The feed
started storing books on 2026-11-21, and no followed game has settled yet,
so there is nothing to measure. That is not evidence either way.

Run it against production, read-only, with the `ev-backtest` workflow
(dispatch). It uploads the same two files. The first meaningful run comes
after the first Sunday the feed covers.

The configuration is saved in the report: seed 20261121, 2,000 resamples,
10 contracts per entry, decision times kickoff − 24 h and − 1 h. Prices are
stored books only; probabilities are the market consensus, the only
approved signal; the vault is never used.
