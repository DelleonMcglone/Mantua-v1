# Task 113 — In-play venue prices compared like with like; merge-when-green inside the repository

Owner, 2026-11-08, on the Task 112 close-out: "in-play prices shown but
never compared — make comparable" and "auto merge to github".

## Like with like

"Never compare pregame with in-play" (spec §6.1) had been implemented as
"never compare an in-play price at all". That left a gap: a venue price for
a game in play is a real price, and Mantua produces an in-play estimate
for the same game (the live-score factor). The honest rule is the spec's
own: compare the same game state.

- `prediction-markets.ts`: `synchronized(game, phase)` returns `pregame`
  when both the venue and Mantua's feed are pregame, `live` when both are
  in play (Kalshi carries no live flag, so in play on Mantua's feed means
  in play there), and null across states. `VenueComparison` names the
  state: "live — compared with Mantua's in-play estimate and the other
  venue's in-play price, never the pregame line" / "venue in play while
  Mantua's feed is pregame — not synchronized". The prices-card row gains
  `venueGapPoints` (Polymarket − Kalshi for the same team, only when both
  venues are in the same state) and `venueComparison`.
- Slate: `venueColumn` takes the game phase; a pregame row's gap is
  pregame against pregame as before; the **live list** now carries
  Mantua's in-play estimate for the home side and each venue's in-play
  price with the gap (live vs live). The live note and the bottom line
  say which in-play games were compared and which were merely shown
  because Mantua's feed still said pregame.
- Brief: the snapshot gains `venueGaps` (Mantua − venue, same team, same
  state) and `venueComparison` ("pregame" / "live vs live" / "not
  synchronized" / "none"); the moneyline line says the state and the gap
  per venue; `confidence.marketComparison` reads "synchronized" for a live
  venue price beside a live estimate even without a Mantua pool.
- Client: the slate's live rows show "home · Mantua 64.9% · Polymarket
  62.0% (+2.9) · Kalshi 61.5% (+3.4)"; the prices card shows "live · vs
  live only" and a Poly − Kalshi column; the brief's snapshot shows
  "Mantua − venues (same team)". Every note says the rule.

What stays forbidden: an in-play venue price against the pregame
sportsbook line (the prices card leaves that gap blank), and any
comparison across states.

## Merge when green, in the repository

GitHub's auto-merge and branch protection are unavailable here (private
repository on a plan without them: "Auto merge is not allowed for this
repository", 403 on branch protection and rulesets). So:

- `.github/workflows/auto-merge.yml` runs when **CI** or **Browser E2E**
  completes for a pull request. For an open, non-draft, same-repository PR
  that carries the **`automerge`** label, it checks that every required
  check run on that commit succeeded (`typecheck + lint + test`,
  `browser e2e (chromium)`, `mobile e2e (…)`), confirms the PR is
  mergeable, squash-merges it, and relies on the repository's new
  delete-branch-on-merge setting.
- A merge made with `GITHUB_TOKEN` does not trigger push workflows, so the
  job then dispatches `ci.yml`, `e2e.yml` and `vercel-production-guard.yml`
  on main (each gained `workflow_dispatch`). Setting an `AUTOMERGE_TOKEN`
  secret makes the merge a user action instead, the push triggers those
  workflows naturally, and the dispatch step is skipped.
- Repository settings changed: `delete_branch_on_merge` on; the
  `automerge` label created. `allow_auto_merge` cannot be enabled on this
  plan.
- The workflow reads from the default branch, so it first applies to PRs
  opened after this one lands.

## Acceptance

- [x] In play on Mantua's feed with Polymarket live: slate live row and
      brief carry Mantua − venue gaps; venue vs venue gap on the prices
      card; nothing against the pregame line.
- [x] Venue live while Mantua's feed is pregame: "not synchronized", no
      gap, said in the note.
- [x] Server and client tsc, eslint, prettier clean; prediction-markets,
      slate-intelligence, matchup-brief and client helper tests pass.
- [x] First `automerge`-labelled PR after this one (#227) exercised the
      workflow: it failed with 403 on listing check runs because the job
      lacked `checks: read`; added, and #227 merged on the rerun.
