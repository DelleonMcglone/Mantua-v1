# Proposal: an owner-authorized recovery from a permanent drawdown stop

**Status: rules agreed by the founder, 2026-12-24. Nothing here is built.** The
founder chose option C, to be built later (see "What the founder decided"). The
risk policy is unchanged. Building this, writing the policy version and each
merge still need the founder's separate approval. Until it is built, a 30% stop
with nothing held is final.

Scope: the paper accounts of Task 027. Live accounts are not covered.

## In short

- **The problem is wider than total loss.** Once the drawdown reaches 30% and
  the account holds nothing, no new buy is allowed, so no trading can win the
  loss back. The stop is then permanent, at 30% as much as at 100%.
- **`main` has it too, with accidental ways out.** On `main`, a reset or a new
  account on the day of the loss shrinks the drawdown and can lift the stop by
  mistake. PR #606 closes those. With #606 there is no way back except a policy
  change or what this document proposes.
- **Recommendation: option C, if a way back is wanted.** A restart that only
  the founder can authorize, with an offline signature, after 24 hours. The
  full drawdown stays on record and on screen, and trading returns in two steps.
- **It would often not be quick.** If the loss is also more than 15% of the money
  the season started with, the season limit is breached, and a restart can be
  requested only after 1 March. After a profitable start to the season it may not
  be. Then, once the weekly limit is clear, the wait is the 24 hours alone.
- **It can wait.** Until it is built, the stop is simply final (option A), which
  is safe. The last audit relayed to this work found no live paper order in
  production, so nothing is known to be waiting on it.

## What the restriction is today

From `docs/risk/policy.json`, version 3:

| Drawdown | Response                                     | Paper buys                |
| -------- | -------------------------------------------- | ------------------------- |
| 10%      | Kelly fraction × 0.5                         | allowed, with a warning   |
| 20%      | Actionable and Wait calls become Investigate | allowed, with a warning   |
| 30%      | No Actionable calls, no new positions sized  | **every new buy refused** |

The policy says what turns a response on. It says nothing about ending one. In
the code a response ends when the drawdown is back above its level, which takes
profit. There is no time limit and no manual release.

Three loss limits also stop buys: 3% a day, 6% an NFL week and 15% a season
(1 March to 1 March). These end with their period.

### When the stop becomes permanent

At 30% or more, profit can come only from what is already there: positions still
held, and buys accepted before the stop that have yet to fill. When both are
gone, no trading can change the figure. Only a late ledger event, a correction
or a policy change can.

Measured on 2026-12-24 with a 10,000 dollar paper account holding nothing, on a
database migrated from zero. Money was moved 100 days after the loss. The
results were the same on `main` (f4e06367) and on #606 (89669868):

| Lost | After 100 days, in a new season | After a reset to 50,000, a 40,000 deposit and a 90,000 side account | New buy                     |
| ---- | ------------------------------- | ------------------------------------------------------------------- | --------------------------- |
| 29%  | 29%                             | 29%                                                                 | not stopped by the drawdown |
| 30%  | 30%, stopped                    | 30%, stopped                                                        | refused                     |
| 50%  | 50%, stopped                    | 50%, stopped                                                        | refused                     |
| 100% | 100%, stopped                   | 100%, stopped                                                       | refused                     |

When money moves on the day of the loss, the two differ (found by the
independent reviewer):

| 10,000 dollar account                               | `main`          | #606         |
| --------------------------------------------------- | --------------- | ------------ |
| Loses 30%, a 90,000 side account opens the same day | 3%, stop gone   | 30%, stopped |
| Loses 50%, is reset to 100,000 the same day         | 4.5%, stop gone | 50%, stopped |

What it would take to leave the stop, if the account could still trade (#606's
rule, the same 10,000 dollar account):

| Lost | Left  | Profit needed to get under 30% | To recover in full |
| ---- | ----- | ------------------------------ | ------------------ |
| 40%  | 6,000 | just over 1,000                | 4,000              |
| 50%  | 5,000 | just over 2,000                | 5,000              |
| 90%  | 1,000 | just over 6,000                | 9,000              |
| 99%  | 100   | just over 6,900                | 9,900              |
| 100% | 0     | impossible at any profit       | impossible         |

So there are two kinds of permanent stop:

1. **Nothing left to win it back with:** 30% or more, with nothing held and no
   buy working. This is the common case.
2. **Total loss:** 100% stays 100% whatever is won later.

## What any mechanism must do

From the founder's instruction of 2026-12-24:

- need explicit authorization;
- keep historical losses;
- never be set off by a change of account size;
- never be automatic;
- change no policy without approval.

## Options

### A. Do nothing

The stop stays for good. It is the safest choice, needs no work, and suits
treating 30% as the end of the paper trial.

Its cost, once #606 is in: the only ways back are to change the policy, or to
start from an empty database, which loses the history.

### B. Loosen the policy

Possible today with no code: a new policy version, confirmed by the owner, in
force 24 hours after it is recorded. For a loss below 100%, the 30% level could
be raised for a time and tightened again at once afterwards.

**Not recommended.** It is not tied to one loss, protects less against the next
one, and lasts until somebody tightens it again. After a total loss it would
mean removing the stop altogether, because 100% passes every level.

### C. An owner-authorized restart (recommended)

The founder signs a statement for one drawdown. From then on the **responses**
are measured from the restart. The **full drawdown** is still measured from the
true peak and is always shown first. It never improves because of a restart.

Its cost:

- **It is new feature work:** a key, a table, a policy section and a signing
  step, for simulated money. D-193 pauses new features, so it needs the
  founder's exception.
- **It is a new rule.** On 2026-12-24 the founder required that a restriction is
  lifted "only through the established recovery rules". This would add one.

## How option C would work

### 1. When it can be asked for

**Step 1, the restart.** All of these must hold, or the request is refused:

- the drawdown **in force** is at its stop. After an earlier restart that is the
  drawdown since that restart, so a working restart cannot be renewed early. A
  restart that has ended or was cancelled counts as at its stop;
- the paper accounts, archived ones included, hold nothing, and no order is
  working. The ordinary recovery is then impossible;
- the ledger ties out today;
- neither the weekly nor the season loss limit is breached. Otherwise a
  signature given now would let buying resume by itself weeks later;
- no other request is open;
- at least 180 days have passed since the last restart, and fewer than two
  restarts have ever been used.

Days in the past that rest on an old price do not refuse it, because they can
never be repaired. The request lists them, and the founder signs that list.

**Step 2** has its own conditions:

- step 1 is in force and has not ended;
- at least 28 days have passed, and at least 20 positions of 10 dollars or more
  have settled since;
- the drawdown since the restart is under 10%;
- the ledger ties out, and neither loss limit above is breached.

**Two cases to plan for:**

- **Total loss:** there is no capital left, so new money must be added before the
  request. A deposit during the request voids it. A full recovery is impossible
  afterwards, so step 1's limits end only through step 2, the 10% stop or a
  cancellation.
- **A position that never settles** refuses a request until its payout or its
  void is recorded through the normal settlement route. There is no shortcut.

### 2. Who authorizes it, and how that is proven

It follows the pattern already used for settlement overrides (review F-11):

1. **Propose.** A command records the request with its reason. This changes no
   limit.
2. **Wait 24 hours,** the policy's own delay for a loosening.
3. **Sign.** The founder signs the exact text offline, with a key whose password
   only they type. Neither the server nor an agent holds the key.
4. **Use.** The signed request is recorded within the next 24 hours, or lapses.
   All its conditions are checked again at that moment.

The signed text names:

- the step (1 or 2), and which restart this is;
- the last ledger event, and a fingerprint (hash) of every event up to it;
- the drawdown in percent and dollars, its peak, and the days that rest on an old
  price, as they read at signing;
- the most capital that may count in step 1, at least 1,000 dollars. Under
  500, the 2% position limit would not allow the 10 dollar positions step 2 asks for;
- the policy version, the restart moment, the last valid moment and a one-time
  number.

**The restart moment is the end of step 1's 24 hours,** fixed when that request
is made. The restart takes effect only when recorded, but measures from that
moment. Whoever records it cannot choose a later one to leave out a loss.

**The signature and the fingerprint are checked on every read.** A row written
straight into the table without the founder's key does nothing. The percentage
is a statement of what was read at signing, and is not checked again, because a
late correction may change it.

A typed statement at a terminal, as used for restoring a model, is weaker: a
program can imitate a terminal. A setting or a workflow button is weaker still.

### 3. Two steps back

|                                    | Step 1                                                                                                                           | Step 2                                  |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Authorized by                      | a first signature                                                                                                                | a second signature                      |
| Half Kelly and Investigate         | **stay on**                                                                                                                      | measured from the restart               |
| The stop                           | 10% down from the best point since the restart, or that loss in dollars reaching 10% of the capital named, whichever comes first | 30% since the restart, as in the policy |
| Capital that counts for the limits | no more than the amount named                                                                                                    | all of it                               |

"The restart" is always the moment of step 1. Step 2 does not start the count
again, so losses made in step 1 still count.

**How a restart ends:**

- **At its 10% stop in step 1.** It is over. Buying stays stopped until a new
  authorization or a full recovery, **even if the full drawdown is by then under
  30%**.
- **At a full recovery,** when the full drawdown is back at zero. This is the
  established rule. The ordinary policy applies again, with no limits left over.
- **By cancellation,** possible only while a restart is active. As with the 10%
  stop, buying then stays stopped until a new authorization or a full recovery.

A restart that was used counts as one of the two, however it ends. A request
withdrawn before its use does not count.

Step 2 is never automatic. Without it, step 1's limits stay until the restart
ends.

**The end is written down.** The first order check or engine run that sees the 10%
stop records it, and it cannot be undone. A dip that recovers before
anything reads it is not caught, because the drawdown is read at the close of
past days and at the present moment.

**Step 1 is lighter than it looks for orders placed by hand.** Half Kelly and
Investigate shape Mantua's sizes and calls, but only warn on a hand-placed
order. For those the real limits are the position limits on the named capital,
the 10% stop and the loss limits.

**The loss limits are never lifted.** A breached daily, weekly or season limit
stops buys until its period ends, whatever a restart says.

### 4. What is recorded

One new insert-only table, protected against change, deletion and emptying, as
the other record tables are. It holds the request, the signature, its use, and
any cancellation or end, each with its time and reason, the drawdown and the dollars
lost at that moment.

Ledger events, accounts, policy versions and stored risk statuses are not
touched. A status read for a time before the restart was recorded gives the same
answer as before it.

### 5. What stays visible

Wherever the drawdown is shown:

> Drawdown 62% from the peak on 3 November (6,200 dollars). Restarted by the
> founder on 5 March, step 1. Since then: 2%.

- The full history, its deepest point and its dollars stay in every report.
- The number of restarts is always shown.
- Results since a restart are never shown without the full figure.
- A restart raises an alert when requested, used, cancelled or ended.

### 6. What happens when it goes wrong

| Situation                                                                               | Result                                                                                   |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A further loss in step 1                                                                | The stop returns at 10% and the restart is over.                                         |
| A further loss after step 2                                                             | The policy's 10%, 20% and 30% levels apply, measured from the restart.                   |
| Another restart too soon, or a third one ever                                           | Refused.                                                                                 |
| Any ledger event between a step 1 request and its use                                   | The request is void. Ask again.                                                          |
| A deposit, withdrawal, reset or new account between a step 2 request and its use        | The request is void.                                                                     |
| Trading between a step 2 request and its use                                            | Allowed. The request lapses if the restart ends or a condition no longer holds.          |
| Two requests, or a request and an order, at once                                        | They take the order book's turn, one at a time. The second is checked against the first. |
| The same signature twice                                                                | Refused: the one-time number is unique.                                                  |
| A loss dated before the restart but recorded after it                                   | Counts as a loss since the restart, and in the full history.                             |
| A gain dated before the restart but recorded after it                                   | Counts in the full history only, never as a gain since the restart.                      |
| The founder, or an operator with the ops key, cancels                                   | The stop applies again at once. Stopping needs no signature and no delay.                |
| A replay                                                                                | Ignores restarts and uses the full drawdown.                                             |
| No restart was ever recorded                                                            | The ordinary policy applies, as today, with or without the policy section.               |
| A row that claims a restart or a step 2 without a valid signature                       | Ignored, with an alert. The restart it claims does not exist.                            |
| A restart was validly used, but its key, policy section or fingerprint no longer checks | Stopped.                                                                                 |
| The table cannot be read                                                                | Stopped, because an ended restart could be hidden.                                       |

### 7. Why nothing else can set it off

| Attempt                                                   | Why it fails                                                                                            |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| A reset, resize, deposit, withdrawal, new or side account | None of them writes a signed request. Between the request and its use, each one voids it.               |
| The same after a restart                                  | The drawdown since the restart follows #606's rules, and the named amount caps the capital that counts. |
| An agent or the assistant                                 | It has no tool for this and no key. The assistant can only read the status.                             |
| A scheduled job                                           | No workflow would have the command. There is no timer that starts or completes a step.                  |
| Someone with database access                              | Can write a row, but not the founder's signature. See the limits below.                                 |
| A change to the policy file naming another key            | Counts as a loosening: the owner's confirmation and 24 hours. See the limit below.                      |

**Limits to know about:**

- **The policy file is protected by review, not by proof.** `ownerConfirmed` and
  `recordedAt` are typed into it. The signature does not rely on them, but the
  choice of key does. The protection is the review of each pull request and the
  founder's approval of each merge.
- **A signature that was given but never used** could be recorded late, with a
  false time, by someone with database access. Cancel a request that will not be
  used.
- **A deleted record.** Someone who can get past the database's protection could
  delete the record that a restart ended or was cancelled. The signed restart
  would then look active again.
- **The ops key can cancel.** It is held by the server's environment, and whoever
  holds it could use up one of the two restarts. That stops trading; it never
  allows it.
- **Someone with database access could falsify the ledger itself.** This
  proposal does not change that.
- **The command needs the production database credentials** on the founder's own
  computer, because no workflow would hold it.

## What it would need

**A policy change, for the founder to approve word for word.** A version 4 with
version 3's `limits` unchanged, and this section beside them:

```json
"recovery": {
  "accountType": "paper",
  "ownerAddress": "<the founder's public address>",
  "delayHours": 24,
  "validHours": 24,
  "minDaysBetween": 180,
  "maxRestarts": 2,
  "stepOneStopPct": 0.1,
  "stepTwoAfterDays": 28,
  "stepTwoMinSettled": 20,
  "stepTwoMinStakeUsd": 10,
  "minCapitalUsd": 1000
}
```

With this note: "Allows a restart of the drawdown responses for paper accounts, at
most twice and 180 days apart, each step signed by the owner. The levels, the
loss limits and the recorded drawdown do not change." It loosens the policy, so
it needs the owner's confirmation and takes effect 24 hours after it is recorded.

**Code, before the policy version is written:**

- The policy reader must know `recovery`, and `risk/changes.ts` must treat adding
  it, or making any value easier, as a loosening. **Today fields it does not know
  are ignored, so this version would be accepted without the owner's
  confirmation.**
- The section stays outside `limits`. Inside, the portfolio optimizer would meet
  a limit it does not know and refuse to size anything.
- One function that decides the responses in force. Sizing, calls, previews,
  orders, the forward simulation, the portfolio view and alerts all use it.
- `risk/responses-read.ts` treats a missing table as "no account, no
  restriction". If the recovery table cannot be read, the answer has to be
  stopped.
- `preview/current-read.ts` and `preview/sources-read.ts` show no response when
  the risk status cannot be read. Orders are still refused then, but the preview
  should say so.

**A migration:** one new table. The next free number was 0094 on 2026-12-24.

**Frozen paths: none, if built as described.** `server/src/env.ts` and
`server/package.json` are frozen, so the key's public address goes in the policy
and the command runs by its path instead of an npm script. The settlement
override code is frozen too, so its pattern is copied, not edited.

**Tests, written first:**

- every rule and row above, on a real database;
- random histories: without a valid signature the responses never differ from
  today's;
- the full drawdown is the same with and without a restart, in every history;
- no size of reset, deposit or side account, at any moment, changes the
  responses during or after a restart;
- a missing table, section or key, and a wrong, late, early, repeated or altered
  signature;
- a request and an order, a reset and a second request at the same moment.

**Details to settle when building:**

- Reading a status must stay read-only. A read that sees the 10% stop answers
  "stopped", and an order check or engine run writes the end. A status for a past
  time, a replay or a what-if never writes one.
- One stray price can trigger the 10% stop. Stop at once, but ask for a fresh
  price before writing the permanent end.
- A full recovery is recorded too, so that a later correction cannot reopen a
  closed restart.
- A restart stopped because its key or policy section was missing does not come
  back by itself when they return.
- A later policy version leaves an active restart valid only while `recovery` is
  unchanged.
- The 180 days count from the recorded use of step 1.

**Order of work.** #606 comes first: without it, a reset could clear the drawdown
since a restart. The loss limit fix comes before use. It gives accounts opened
during a season a working season limit. One gap remains in it: a breached loss
limit can read "ok" while a losing position has no buyers or its market has
closed. It is open as finding SF-017 in [findings.md](../security/findings.md).
By the founder's decision of 2026-12-24, a restart may not be authorized on those
limits until it is resolved and tested.

## What the founder decided (2026-12-24)

| Question                                 | Decision                                                                          |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| Is 30% the end, or is a way back wanted? | A signed way back: option C                                                       |
| When to build it                         | Later. D-193 stands                                                               |
| May a restart follow a total loss?       | Yes, on the same terms                                                            |
| The values and the key                   | Accepted as proposed, with a new offline key                                      |
| The policy text                          | Not approved yet. It comes back to the founder word for word before it is written |
| PR #606                                  | To be updated, checked and reviewed. The merge needs a separate yes               |

## The questions as they were put

1. **Is 30% the end, or is a way back wanted?** A (the stop is final), B or C.
   Recommended: C if a way back is wanted.
2. **When to build it.** Choosing C needs an exception to D-193. Recommended:
   settle the rules now, build later, and leave the stop final until then.
3. **Total loss:** may a restart follow a 100% loss, or is that final?
   Recommended: allowed, on the same terms.
4. **The values:** 24 hours, 180 days between restarts, two in all, a 10% stop in
   step 1, at least 1,000 dollars named, then 28 days and 20 settled positions of
   10 dollars. They are
   judgements, not measurements. With both restarts used and each one falling to
   its 30% stop, about 34% of the peak would be left, or less if a held position
   falls past the stop. The loss limits slow this but do not cap it.
5. **The key:** a new offline key, or the one for settlement overrides.
   Recommended: a new one, so that one lost key does not open both.
6. **The policy text above,** if C is chosen.
7. **PR #606:** merge it before the mechanism exists, or keep holding it. Merging
   closes the accidental ways out, so a 30% stop with nothing held becomes final
   until C is built. Holding keeps a drawdown that a same-day reset can erase.
   Recommended: merge it first, once decision 1 is made.
