# Game-level market comparison · draft for review

This proposal has no EXP id and no authority to collect, read or score real observations. It is separate from the season-long playoff protocol and existing prospective studies. From server, run `node --import tsx src/scripts/prospective-preflight.ts` to print the proposed parameters, their SHA-256 fingerprint and current rights blockers. Exit 2 means blocked. The fingerprint covers the parameter object only.

## Registration before any collection

1. The founder resumed quantitative research under [D-194](../decisions/v2-open-decisions.md#d-194--resume-quantitative-research-on-fresh-rights-cleared-data-founder-2026-12-23). Obtain independent statistical review and recorded storage and evaluation rights for every source and derived input. Verify training and retention obligations separately. Do not use suspended forecasts or substitute another feed. If depth rights are unavailable, keep the proposed run blocked pending a revised registration.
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

## D-194 implementation update · 2026-12-23

The founder authorized resuming quantitative research only with fresh, rights-cleared observations. The authorization is independent of source rights and experiment registration. Keep live trading and model promotion disabled. The preflight reads registry metadata without contacting providers. The source inventory reports evaluation rights separately from storage, derivative rights, NFL scope and retention readiness. A training or display permission does not grant evaluation rights under this check.

Use a prospective window in UTC milliseconds. Registration must precede the inclusive start. The report cutoff must be at or after the exclusive end. Allow time for both pregame decisions and result confirmation when setting the boundaries. The window validator checks observation and receipt times, fee availability and final availability. A missed input remains missing in the scheduled denominator. These checks use supplied timestamps. An approved pipeline must independently verify the registration, source lineage, actual receipt times and absence of prior cohort use.

### Specialist family proposed for independent review

The separate QUANT-04 draft compares five NFL specialists from the model registry (Elo, quarterback, injury, rest and home) with the same consensus. Each specialist has two variants, standalone and an equal-weight probability blend with consensus. At two horizons this gives 20 planned comparisons. Print the complete list and model input requirements with `node --import tsx src/scripts/specialist-preflight.ts prospective` from server. This identifier is a placeholder for the readiness check only.

Use the primary protocol's practical gain, paired log-loss statistic, sample and weekly uncertainty rules. Keep one Holm family of 20 at 0.05, counting an unavailable comparison as p = 1. The standalone versus blend difference is descriptive. Require the same market snapshot and observation time for every specialist. If a forecast is late or absent exclude the decision for every model and report the loss of coverage. Freeze the full list with input-source mappings, rights evidence, training cutoffs and immutable model artifacts before registration. The draft version list follows the repository registry and must be rechecked at registration. Use a distinct fresh cohort. Do not reuse the primary confirmatory cohort or any previously accessed holdout.
