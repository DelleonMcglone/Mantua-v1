# Game-level market comparison · draft for review

This proposal has no EXP id and no authority to collect, read or score real observations. It is separate from the season-long playoff protocol and existing prospective studies. From server, run `node --import tsx src/scripts/prospective-preflight.ts` to print the proposed parameters, their SHA-256 fingerprint and current rights blockers. Exit 2 means blocked. The fingerprint covers the parameter object only.

## Registration before any collection

1. Obtain the owner's decision to resume this work, independent statistical review, and recorded storage and evaluation rights for every source and derived input. Verify training and retention obligations separately. Do not use suspended forecasts or substitute another feed. If depth rights are unavailable, keep the proposed run blocked pending a revised registration.
2. Freeze a single eligible candidate, version, training cutoff, consensus construction, outcome rule hash, event mapping, fee schedule and benchmark code commit. Document upstream provenance. Have the reviewer confirm the fresh cohort is disjoint from all previous evaluation sets. Record six named consecutive future NFL seasons, beginning with the first complete season after approval. Exclude preseason. Exclude every spent holdout.
3. Before the first forecast, append an experiment entry with owner and reviewer references, this protocol, the frozen artifacts and parameter digest, exact UTC window, new sealed cohort ID and access log. Check both registries. Any changed hypothesis, feed, window or method needs a new registration. The current preflight cannot enable a run.

## Collection and scoring

Use an independent schedule manifest for all regular and postseason games. Preserve original kickoff, reschedules, cancellations and missing snapshots. Freeze the decision clock before observation. If the game moves after a decision, retain the original record and mark the affected comparison unavailable. Never reconstruct a prediction or quote using later information.

Record the candidate and proportional de-vigged consensus for the same home-win outcome at kickoff minus 24 hours and minus one hour. For each horizon use the latest observation both published and received by the deadline, at most five minutes old. Preserve input fingerprints, model version, source, venue and receipt times, immutable revisions and rule hash. Require a same-source close strictly after the decision and before kickoff, received before kickoff and at most five minutes old. Score only corroborated finals available by the report cutoff under the frozen rules. Hold corrections for independent resolution. Track voids, unavailable labels and missing inputs against the scheduled denominator.

For each matched contract retain the permitted order book and the fee per contract for the proposed five-contract YES purchase, including when the fee was known. Reject stale, incomplete or crossed books and unknown fees for pricing. Report volume-weighted ask plus fee in payout units. A displayed fill is hypothetical. Neither a prediction nor a reference closing line establishes tradability.

## Analysis fixed for review

The two primary comparisons are NFL home-win probability at the two decision horizons. Freeze a 50:50 arithmetic mean of candidate and consensus probabilities. Use paired consensus minus blend log loss in natural units, clipped by the shared scoring rule. Positive gain favors the blend. Require a practical gain of at least 0.005 at each horizon.

Analyze once after six complete seasons. Require at least 1,470 paired games and 115 distinct Monday UTC kickoff weeks per horizon. These proposed minima draw on EXP-031 and D-184. They do not establish power for this exact family. Recheck power before registration without opening outcomes. Shortfalls are inconclusive. No interim hypothesis tests, optional extensions or replacement samples. During collection inspect data quality only. Stop on rights withdrawal, leakage or integrity failure and record the interruption without a verdict.

Use 10,000 paired whole-week bootstrap draws with seed 202712. Report 95% percentile intervals. For the planned one-sided null of nonpositive gain, center game gains by the observed mean, resample weeks and count null means at least as large as observed. Use (count + 1) / 10001. Apply Holm at 0.05 across both horizons, retaining missing tests at p = 1. Require both adjusted tests and both practical thresholds for a positive family result. Independent review must resolve any disagreement with a season-block sensitivity analysis. The descriptive report computes intervals only. No confirmatory test has run.

Report Brier, log loss, fixed-bin calibration, signed reference CLV and their coverage descriptively. For each binary side, CLV in basis points is the sign of blend minus consensus times the change in consensus times 10,000. A tie has no selection. Soccer draw contracts are separate binary markets. Do not add side counts as independent games. Intervals need at least 30 contributing weeks. Bin-level Wilson intervals are descriptive. The weekly intervals apply to aggregate statistics.

## Promotion remains separate

Apply every check in [the existing criteria](../shadow-promotion-criteria.md) at both decision times, including a full season, 849 games minimum, at least 99% coverage, at most 1% failures, bias and calibration checks, the 0.002 non-inferiority tolerance and 0.005 equivalence band. No benchmark result bypasses the lifecycle checks, independent review or owner decision. A null, negative or inconclusive result must remain in the registry.
