# Prompt history — season analysis (Task 115)

## Original prompt (owner, 2026-12-10)

> Goal. We need the model to be able to produce analysis based off of in
> addition to the data that it already has, the data that it has
> accumulated over this season, so that it can help make the best informed
> decisions. It cannot predict who's going to win or lose. We already have
> established that. But it needs to be able to continue to aggregate
> information over the course of this season that will give bettors the
> best informed decisions that they can make, especially when the playoffs
> starts.

## Refined prompt

Add a season-aggregate analysis layer for the NFL (the 2026 regular
season, then the playoffs), built only from what Mantua already stores:
final scores, stored plays, box-score totals, the recorded sportsbook
lines (`market_observations`), the official standings rows and the
agent's own scored forecast ledger. Per team and per matchup it returns
facts that update as games finish:

1. **Team vs the market** — results against the closing price (wins above
   the market's expectation) and against the closing spread.
2. **Season trends** — points by quarter, turnovers, close-game record,
   last four games against the season, results against winning teams.
3. **Playoff picture** — the official seeds per conference, remaining
   schedule and its strength, record against current playoff teams.
4. **Mantua's own track record** — where the agent's estimates and the
   market missed this season, by team and by favourite band.

Every figure carries its sample size and an as-of time; a figure whose
interval cannot separate it from chance is labelled so ("within the
noise") and small samples are "too few to judge". It never names a
winner, an edge or a bet: findings are context and research priorities in
the existing vocabulary (Research further / Monitor / Paper trade / Pass).

Surfaces (owner's choice, 2026-12-10): a new agent tool for season
questions, and a "Season context" factor in the matchup brief.

**Success:** the agent and the brief cite these season facts with sample
sizes; unit tests pass on fixture seasons; type check and lint are clean.
**Failure:** any number not traceable to stored rows, any figure computed
from fewer games than it claims, any figure the database does not hold,
or any wording that reads as a pick.

## Why the refined prompt is better

The original states the goal but not what "analysis" means, where it
appears, or how to keep a season's small samples from reading as
predictions. The refinement names the four analyses (chosen by the owner),
the only data they may use, the two surfaces, the noise labels that keep
17-game samples honest, and testable success and failure conditions.
