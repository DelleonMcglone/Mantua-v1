# Hand check of research findings — 2026-11-23

Task 030's hand check, on production run `RR-ba89fdc2-6067-4a1d-9f59-a92b87f7034e`
([workflow run 45238300614](https://github.com/DelleonMcglone/Mantua-v1/actions/runs/45238300614)),
the first run, over the week 11 Monday game and the week 12 slate. Every stored
finding was checked (45, more than the 30 the brief asks for); the run produced
only two types (44 injury or status findings, 1 lineup).

Checked against: the cited record (ESPN news and injuries fetched again on
2026-11-23; the nflverse week 11 report and the latest weekly roster).

- **Accurate**: the claim matches what the source says.
- **Excerpt supports**: every name, number and status in the claim is in the
  cited excerpts (the brief's faithfulness rule).
- **Entities**: the linked player, team and game are right.
- **Attribution**: the outlet and reliability tier are right.

## Result

|                   | Yes | No  |
| ----------------- | --- | --- |
| Accurate          | 45  | 0   |
| Excerpt supports  | 44  | 1   |
| Entities right    | 45  | 0   |
| Attribution right | 45  | 0   |

Issues found and fixed in the follow-up branch `030-research-fixes`:

1. Finding 14: the faithfulness check let an ordinal ("second start") through
   that the excerpt lacked. Number words and ordinals now count as numbers.
2. Finding 15: "season-ending" was not in the status vocabulary, so the
   "already in Mantua" check could not compare it. It now reads as out.
3. A status word ending a sentence ("Doubtful.", "Injured Reserve") was also
   reported as a name in two rejections. Both were rejected for other valid
   reasons as well, but the reason list was wrong. Status words are no longer
   read as names; they are checked as statuses.

All 11 rejections were right: four claims of more than one sentence, six
naming a player, team or place the cited excerpt did not contain, and one
excerpt of 23 words.

## Findings

| #   | Finding                                                                                                                                                                            | Accurate | Excerpt supports | Entities | Attribution | Notes                                                                                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------- | -------- | ----------- | ------------------------------------------------------------------------------------------------------------ |
| 1   | F-7456555daf608d3d v1: The official week 11 final injury report lists Jalen Davis (CB, CIN) as Doubtful (Hamstring).                                                               | yes      | yes              | yes      | yes         |                                                                                                              |
| 2   | F-1ebdd1038874b870 v1: The official week 11 final injury report lists Oren Burks (LB, CIN) as Out (Groin).                                                                         | yes      | yes              | yes      | yes         |                                                                                                              |
| 3   | F-d4ac54cd41cdbcf1 v1: The official week 11 final injury report lists Dalton Risner (G, CIN) as Out (Knee).                                                                        | yes      | yes              | yes      | yes         |                                                                                                              |
| 4   | F-a3e6b3458635d7db v1: The official week 11 final injury report lists Andrei Iosivas (WR, CIN) as Doubtful (Thumb).                                                                | yes      | yes              | yes      | yes         |                                                                                                              |
| 5   | F-badb7e0c14480dcb v1: The official week 11 final injury report lists Kyle Dugger (S, CIN) as Questionable (Quadricep).                                                            | yes      | yes              | yes      | yes         |                                                                                                              |
| 6   | F-7a4e28a0e23c0d99 v1: The official week 11 final injury report lists Daxton Hill (CB, CIN) as Questionable (Illness), with no practice participation.                             | yes      | yes              | yes      | yes         |                                                                                                              |
| 7   | F-cb59caaafea9d0ac v1: The official week 11 final injury report lists Swayze Bozeman (LB, CIN) as Questionable (Forearm).                                                          | yes      | yes              | yes      | yes         |                                                                                                              |
| 8   | F-0e25ec34197f955e v1: The official week 11 final injury report lists Dylan Fairchild (G, CIN) as Questionable (Oblique).                                                          | yes      | yes              | yes      | yes         |                                                                                                              |
| 9   | F-46304aa665e58c84 v1: The official week 11 final injury report lists Brian Parker II (G, CIN) as Questionable (Knee).                                                             | yes      | yes              | yes      | yes         |                                                                                                              |
| 10  | F-fd0a758d7cd16edd v1: The official week 11 final injury report lists Lucas Patrick (C, WAS) as Questionable (Concussion).                                                         | yes      | yes              | yes      | yes         |                                                                                                              |
| 11  | F-d748700ca8c0942c v1: The official week 11 final injury report lists Amik Robertson (CB, WAS) as Questionable (Ankle), with no practice participation.                            | yes      | yes              | yes      | yes         |                                                                                                              |
| 12  | F-0990b5bf545acfc5 v1: The official week 11 final injury report lists Rachaad White (RB, WAS) as Questionable (Heel), with no practice participation.                              | yes      | yes              | yes      | yes         |                                                                                                              |
| 13  | F-8a3af48ef0f49763 v1: The official week 11 final injury report lists Jacory Croskey-Merritt (RB, WAS) as Questionable (Groin).                                                    | yes      | yes              | yes      | yes         |                                                                                                              |
| 14  | F-8d92f9b3e52e35d2 v1: ESPN reports Fernando Mendoza made his second start for the Raiders and describes him as the Raiders' starting QB.                                          | yes      | no               | yes      | yes         | "second start" is in ESPN's description but not in the cited excerpt; the checker missed the ordinal (fixed) |
| 15  | F-40eff268742c7108 v1: ESPN reports 49ers right tackle Colton McKivitz suffered what is believed to be a fractured and dislocated left ankle, and calls it a season-ending injury. | yes      | yes              | yes      | yes         | no status class for "season-ending", so the Mantua check reads unknown (fixed)                               |
| 16  | F-b4e9da4ca9381fbd v1: ESPN lists Deommodore Lenoir (CB) as Questionable.                                                                                                          | yes      | yes              | yes      | yes         |                                                                                                              |
| 17  | F-ba974cad6ab7fe3a v1: ESPN lists Carson Beck (QB) with status Out.                                                                                                                | yes      | yes              | yes      | yes         |                                                                                                              |
| 18  | F-1383dcb09ce56edf v1: ESPN lists Jon Gaines II (G) with status Out.                                                                                                               | yes      | yes              | yes      | yes         |                                                                                                              |
| 19  | F-9e3fd3ad8d0b615a v1: ESPN lists Marlon Humphrey (CB) with status Out.                                                                                                            | yes      | yes              | yes      | yes         |                                                                                                              |
| 20  | F-4b402e77aee57165 v1: ESPN lists Nnamdi Madubuike (DT) with status Out.                                                                                                           | yes      | yes              | yes      | yes         |                                                                                                              |
| 21  | F-0235ce7873dd4adc v1: ESPN lists Christian Benford (CB) with status Out.                                                                                                          | yes      | yes              | yes      | yes         |                                                                                                              |
| 22  | F-ed7bca0589070d0f v1: ESPN lists Dorian Williams (LB) with status Out.                                                                                                            | yes      | yes              | yes      | yes         |                                                                                                              |
| 23  | F-8b253fac97e3a1b0 v1: ESPN lists Kyler Gordon (CB) with status Out.                                                                                                               | yes      | yes              | yes      | yes         |                                                                                                              |
| 24  | F-7e2781d69c5e98ee v1: ESPN lists Jake Ferguson (TE) with status Out.                                                                                                              | yes      | yes              | yes      | yes         |                                                                                                              |
| 25  | F-2213bf1c1c4627c4 v1: ESPN lists Tyler Booker (G) with status Out.                                                                                                                | yes      | yes              | yes      | yes         |                                                                                                              |
| 26  | F-92b6d05312e10c40 v1: ESPN lists P.J. Locke (S) with status Out.                                                                                                                  | yes      | yes              | yes      | yes         |                                                                                                              |
| 27  | F-283476452706ec3e v1: ESPN lists Wyatt Teller (G) with status Out.                                                                                                                | yes      | yes              | yes      | yes         |                                                                                                              |
| 28  | F-9cba375a27282d4c v1: ESPN lists Marvin Harrison Jr. (WR) with status Out.                                                                                                        | yes      | yes              | yes      | yes         | traded: ESPN and the latest nflverse roster both list him with Houston                                       |
| 29  | F-f9968ceefd878de6 v1: ESPN lists Danielle Hunter (DE) with status Out.                                                                                                            | yes      | yes              | yes      | yes         |                                                                                                              |
| 30  | F-f80b7b2a83161b29 v1: ESPN lists Woody Marks (RB) with status Out.                                                                                                                | yes      | yes              | yes      | yes         |                                                                                                              |
| 31  | F-86fabb265a5d8999 v1: ESPN lists Sauce Gardner (CB) with status Out.                                                                                                              | yes      | yes              | yes      | yes         |                                                                                                              |
| 32  | F-060d80321c237f61 v1: ESPN lists Bernhard Raimann (OT) with status Out.                                                                                                           | yes      | yes              | yes      | yes         |                                                                                                              |
| 33  | F-ca164c36db87b572 v1: ESPN lists Robert Hainsey (C) with status Out.                                                                                                              | yes      | yes              | yes      | yes         |                                                                                                              |
| 34  | F-7bedbac225201733 v1: ESPN lists Kenneth Walker III (RB) with status Out.                                                                                                         | yes      | yes              | yes      | yes         |                                                                                                              |
| 35  | F-5837d2a85a178134 v1: ESPN lists Trey Smith (G) with status Out.                                                                                                                  | yes      | yes              | yes      | yes         |                                                                                                              |
| 36  | F-fdc4bc5d07797fc4 v1: ESPN lists Jaylon Moore (OT) with status Out.                                                                                                               | yes      | yes              | yes      | yes         |                                                                                                              |
| 37  | F-7142e31a854bb74a v1: ESPN lists Daiyan Henley (LB) with status Out.                                                                                                              | yes      | yes              | yes      | yes         |                                                                                                              |
| 38  | F-e5bc4bbc70adafc1 v1: ESPN lists Kendall Williamson (S) with status Out.                                                                                                          | yes      | yes              | yes      | yes         |                                                                                                              |
| 39  | F-8d6ae8acc67f9d22 v1: ESPN lists Kyler Murray (QB) with status Out.                                                                                                               | yes      | yes              | yes      | yes         |                                                                                                              |
| 40  | F-a0c4f80209444294 v1: ESPN lists Jordan Addison (WR) with status Out.                                                                                                             | yes      | yes              | yes      | yes         |                                                                                                              |
| 41  | F-70bf04483e35300c v1: ESPN lists Taliese Fuaga (OT) with status Out.                                                                                                              | yes      | yes              | yes      | yes         |                                                                                                              |
| 42  | F-8c0b8e13e2968e6c v1: ESPN lists Erik McCoy (C) with status Out.                                                                                                                  | yes      | yes              | yes      | yes         |                                                                                                              |
| 43  | F-e86b5104f29ec462 v1: ESPN lists Smael Mondon Jr. (LB) with status Out.                                                                                                           | yes      | yes              | yes      | yes         |                                                                                                              |
| 44  | F-f5315e46881b6888 v1: ESPN lists Nick Herbig (LB) with status Out.                                                                                                                | yes      | yes              | yes      | yes         |                                                                                                              |
| 45  | F-0ddce57d6d106f9c v1: ESPN lists Malik Willis (QB) on Injured Reserve and reports head coach Jeff Hafley said surgery for Willis' groin/core injury is not foreseen at this time. | yes      | yes              | yes      | yes         |                                                                                                              |

## Timeliness

Not measurable yet: timeliness needs official releases that come after the
first recorded run. The week 12 final reports (from 2026-11-24 for Thursday's
games) are the first; the `research-eval` workflow reports them once those
games have reports.
