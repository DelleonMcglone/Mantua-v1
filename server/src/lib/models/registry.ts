/**
 * Task 005 — the model registry: one entry per model, with what it is,
 * what it reads and how it is trained. `usesMarket` is false for every
 * entry by rule (a model fed market prices cannot say when the market is
 * wrong); the test enforces it. Fitted configurations per fold are written
 * to each run's `run.json`.
 */

export interface RegistryEntry {
  name: string;
  version: string;
  kind: "independent" | "specialist";
  method: string;
  inputs: string[];
  usesMarket: false;
  training: string;
  config: string;
}

const WF =
  "walk-forward: each season fitted on 2016 to the season before; configuration and ridge penalty chosen on an inner split of those seasons";

export const REGISTRY: readonly RegistryEntry[] = [
  {
    name: "margin-rating",
    version: "1.0.0",
    kind: "independent",
    method:
      "Ridge regression of final margins on team ratings + home edge, recency-weighted, prior = last season; margin → probability by logistic fit",
    inputs: ["final scores (nflverse games.csv)"],
    usesMarket: false,
    training: WF,
    config: "half-life 6/12/∞ weeks × previous-season weight 0.3/0.6 × λ 2/8",
  },
  {
    name: "efficiency",
    version: "1.0.0",
    kind: "independent",
    method:
      "Opponent-adjusted EPA per play, offence and defence (Task 085 adjustment), prior = last season's adjusted net; ridge logistic",
    inputs: ["play-by-play EPA (nflverse pbp)"],
    usesMarket: false,
    training: WF,
    config: "phantom prior plays 150/300/600",
  },
  {
    name: "team-stats-logistic",
    version: "1.0.0",
    kind: "independent",
    method:
      "Regularised logistic regression on box-score rates (yards per play for/against, giveaways, takeaways, sack rates, penalty yards), blended with last season",
    inputs: ["weekly team stats (nflverse stats_team_week)"],
    usesMarket: false,
    training: WF,
    config: "prior weight 2/4/8 games",
  },
  {
    name: "elo",
    version: "1.0.0",
    kind: "specialist",
    method:
      "Walk-forward Elo difference + constant home edge; the baseline of the other specialists",
    inputs: ["final scores"],
    usesMarket: false,
    training: WF,
    config: "Elo grid K 16–28, home 15–60, carry 0.35–0.8, margin on/off (Task 004)",
  },
  {
    name: "qb",
    version: "1.0.0",
    kind: "specialist",
    method:
      "Log-odds adjustment to the Elo baseline from expected-starter QB value minus the starters behind the rating",
    inputs: ["QB EPA per dropback", "injury report", "announced starter (inactives time only)"],
    usesMarket: false,
    training: WF,
    config: "no intercept; silent when the QB value difference is 0",
  },
  {
    name: "injury",
    version: "1.0.0",
    kind: "specialist",
    method:
      "Log-odds adjustment from expected starter-level non-QB absences by group and the OL cluster",
    inputs: ["injury report", "snap counts"],
    usesMarket: false,
    training: WF,
    config: "no intercept; silent when nobody relevant is listed",
  },
  {
    name: "rest",
    version: "1.0.0",
    kind: "specialist",
    method:
      "Log-odds adjustment from rest difference, bye, short week, visitor travel, time zones, early-West kickoffs",
    inputs: ["schedule", "stadium locations"],
    usesMarket: false,
    training: WF,
    config: "no intercept; silent with equal rest at a neutral site",
  },
  {
    name: "home",
    version: "1.0.0",
    kind: "specialist",
    method:
      "Log-odds adjustment to the Elo baseline's constant home edge for neutral sites, games abroad and the post-2020 era",
    inputs: ["schedule (location, stadium)"],
    usesMarket: false,
    training: WF,
    config: "no intercept; silent for a home stadium before 2020",
  },
];
