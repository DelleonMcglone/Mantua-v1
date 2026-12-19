# nflverse licensing verification (D-191 item 3, OD-1, E-4)

Read 2026-12-18 and 2026-12-19. OD-1 is P0. This is a reading of public
licence files and terms pages, not legal advice. **It authorizes
nothing.** The registry entry for nflverse is not changed by this PR.

## Finding

The CC-BY 4.0 licence on the nflverse data repositories does not, on its
own, establish a right to use the data commercially or to train on it.
nflverse licenses its own compilation and says the underlying data
belongs to others. Those others' terms restrict commercial use, automated
collection and, in two cases, AI use. One file Mantua reads has no
licence at all. The open questions are contractual and need counsel.

## What was read

| Item                                       | What it says                                                                                                   | Where                              |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| nflreadr, nflfastR (software)              | MIT                                                                                                            | Each repository's `LICENSE.md`     |
| nflverse/nflverse-data (data releases)     | CC-BY 4.0                                                                                                      | Repository `LICENSE`               |
| nflverse/nflverse-pbp                      | CC-BY 4.0                                                                                                      | Repository `LICENSE`               |
| nflverse/nfldata (Lee Sharpe's games file) | **No licence file**                                                                                            | Repository root                    |
| nflreadpy README                           | Most nflverse data is CC-BY 4.0; FTN charting is CC-BY-SA 4.0 with attribution to "ftndata.com via nflverse"   | README                             |
| nflreadr terms of use                      | "NFL data accessed by this package belong to their respective owners, and are governed by their terms of use." | Package documentation              |
| NFL.com terms, section 1.3                 | Personal, non-commercial use; no systematic retrieval                                                          | nfl.com/legal/terms                |
| Disney (ESPN) terms                        | Personal, non-commercial use; no AI tool development, training or benchmarking                                 | disneytermsofuse.com               |
| Sports Reference data use                  | No AI training or prompting                                                                                    | sports-reference.com/data_use.html |
| PFF, Next Gen Stats terms                  | **Not read**                                                                                                   | n/a                                |

The software licences cover code only. A repository being open source
says nothing about the data it downloads (D-191 constraint: do not
activate a source because its repository is open).

## The files Mantua reads

| nflverse file                | Read by                                                             | Used for                                        | Stated or likely upstream                                                                                | Risk                                                                |
| ---------------------------- | ------------------------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `schedules/games.csv`        | `adjust-data.ts`, `research/live.ts`, history and benchmark scripts | Results, kickoff, rest, the closing line column | The nfldata games file (no licence); the scores are NFL results; the line columns have an unnamed source | High: no licence on the origin file                                 |
| `pbp/play_by_play_<year>`    | `models-data.ts`                                                    | EPA team strength (offline models)              | NFL feeds, through nflfastR                                                                              | High: NFL.com terms                                                 |
| `stats_team`, `stats_player` | `models-data.ts`, `adjust-data.ts`                                  | Team and quarterback inputs                     | Derived from the play-by-play                                                                            | High: same as play-by-play                                          |
| `players/players.csv`        | `adjust-data.ts`                                                    | Id crosswalk                                    | Mixed (NFL, others)                                                                                      | Medium                                                              |
| `weekly_rosters`             | `research/live.ts`                                                  | Research agents                                 | NFL feeds                                                                                                | High                                                                |
| `injuries`                   | `adjust-data.ts`, `research/fetch.ts`, `research/live.ts`           | QB availability, research agents                | Not named by nflverse (low confidence)                                                                   | Unknown                                                             |
| `snap_counts`                | `adjust-data.ts`                                                    | Starter detection                               | Pro Football Reference, per nflverse's documentation (not re-read for this note)                         | Highest for AI use: Sports Reference bars AI training and prompting |

Not read by Mantua: FTN charting, depth charts (ESPN since 2025), Next
Gen Stats, PFF, contracts, draft and combine tables.

## What this means for each use

| Use                                                                         | Registry state            | Reading                                                                                                                                                                             |
| --------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Store                                                                       | Registered                | Unverified in substance. Lowest risk, but the games file has no licence.                                                                                                            |
| Model training (v_adjustments, EPA models, Elo history)                     | Registered since Track D4 | Rests on the CC-BY label alone. The upstream terms cut against commercial use. D-191 item 3: no _additional_ commercial training or evaluation on unverified inputs until verified. |
| Evaluation                                                                  | Unverified                | Same inputs, same question.                                                                                                                                                         |
| External inference (research agents send rosters and injuries to Anthropic) | Suspended                 | Stays suspended. Snap counts never were sent, but rosters and injuries were.                                                                                                        |
| Display, redistribution                                                     | Not registered            | Not done.                                                                                                                                                                           |

## Questions for counsel

1. Does CC-BY 4.0 on nflverse's compilation give Mantua any right against
   the upstream owners, or only against nflverse?
2. Are game results, schedules and play descriptions facts that Mantua
   may use regardless of the publisher's terms, given Mantua never
   accepted NFL.com's terms and downloads from GitHub?
3. Does training a rating model on such facts differ, legally, from
   displaying them?
4. Is the Sports Reference restriction binding on a party that received
   snap counts through nflverse?
5. What does the missing licence on nfldata mean for `games.csv`?

## Options (none taken)

| Option                                                              | Effect                                                                                                                     | Cost                                                                                 |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| A. Counsel answers the five questions                               | Settles OD-1 either way                                                                                                    | Legal fee, not estimated here                                                        |
| B. Ask nflverse and Lee Sharpe for written terms for the games file | May close question 5                                                                                                       | An email                                                                             |
| C. Drop `snap_counts` from `adjust-data.ts`                         | Removes the one input with an explicit AI bar. Changes the v_adjustments inputs, so it is a new model version, not an edit | Engineering; needs an owner decision because v_adjustments is a registered candidate |
| D. Replace results and schedules with a licensed feed               | Sportradar already supplies NFL schedules and results; rights depend on the agreement (E-7)                                | Depends on E-7                                                                       |

## Until verified

- No new model, experiment or evaluation is started on nflverse inputs.
- Existing artifacts are kept. Nothing is deleted.
- nflverse content is not sent to an external model provider.
- The registry keeps `nflverse` as registered for `ingest_store` and
  `model_training` from Track D4; whether to move `model_training` to
  `unverified` (which would stop `serving:refresh` and the benchmark
  scripts) is the owner's call and is not made here.
