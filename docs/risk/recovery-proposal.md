# Proposal: an owner-authorized recovery from a permanent drawdown stop

**Status: proposal for the founder, 2026-12-24. Nothing here is built.** The
risk policy is unchanged. No recovery exception exists, and none may be added
without the founder's approval.

Scope: the paper accounts of Task 027. Live accounts are not covered.

## In short

- **The problem is wider than total loss.** Once the drawdown reaches 30% and
  the account holds nothing, no new buy is allowed, so nothing can win the loss
  back. The stop is then permanent, at 30% as much as at 100%.
- **It is on `main` today.** PR #606 did not create it. #606 removes ways a
  change of account size could shorten a drawdown.
- **Recommendation: option C.** A restart that only the founder can authorize,
  with an offline signature, after 24 hours. It keeps the full drawdown on
  record and on screen, and returns to trading in two steps.
- **It would not waive the loss limits.** After a loss of 15% or more in a
  season, buying can stay stopped until 1 March whatever is decided here.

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
gone, nothing can change the figure.

Measured on 2026-12-24 with a 10,000 dollar paper account holding nothing, on a
database migrated from zero. The results were the same on `main` (f4e06367) and
on #606 (89669868):

| Lost | After 100 days, in a new season | After a reset to 50,000, a 40,000 deposit and a 90,000 side account | New buy                     |
| ---- | ------------------------------- | ------------------------------------------------------------------- | --------------------------- |
| 29%  | 29%                             | 29%                                                                 | not stopped by the drawdown |
| 30%  | 30%, stopped                    | 30%, stopped                                                        | refused                     |
| 50%  | 50%, stopped                    | 50%, stopped                                                        | refused                     |
| 100% | 100%, stopped                   | 100%, stopped                                                       | refused                     |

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

Its cost: the only ways back are to change the policy for everyone or to start
from an empty database, which loses the history.

### B. Loosen the policy

Possible today with no code: a new policy version, confirmed by the owner, in
force 24 hours after it is recorded.

**Not recommended.** After a total loss, only removing the 30% response would
allow a buy, because a 100% drawdown passes every level. That removes the
protection from every later loss too. It is also not tied to one event, and it
lasts until somebody tightens the policy again.

### C. An owner-authorized restart (recommended)

The founder signs a statement for one drawdown. From then on the **responses**
are measured from the restart. The **full drawdown** is still measured from the
true peak and is always shown first. It never improves because of a restart.

## How option C would work

### 1. When it can be asked for

All of these must hold, or the request is refused:

- the drawdown is 30% or more;
- the paper accounts, archived ones included, hold nothing and no order is
  working, so the ordinary recovery is impossible;
- no day in the drawdown rests on a missing or old price, and the ledger ties
  out;
- no other request is open, and no restart has been used in this season
  (1 March to 1 March).

### 2. Who authorizes it, and how that is proven

It follows the pattern already used for settlement overrides (review F-11):

1. **Propose.** A command records the request with its reason. This changes no
   limit.
2. **Wait 24 hours,** the policy's own delay for a loosening.
3. **Sign.** The founder signs the exact text offline, with a key whose password
   only they type. Neither the server nor an agent holds the key.
4. **Use.** The signed request is recorded within the next 24 hours, or lapses.

The signed text names:

- the step (1 or 2), and which restart this is;
- the drawdown in percent and dollars, and the peak it is measured from;
- the accounts, their capital and the last ledger event;
- the most capital that may count in step 1;
- the policy version, the restart moment, the last valid moment and a one-time
  number.

**The restart moment is the end of the 24 hours,** fixed when the request is
made. Whoever records the signature cannot choose a later one to leave out a
loss.

**The signature is checked on every read,** against the database's own ledger.
A row written straight into the table without the founder's key does nothing.

A typed statement at a terminal, as used for restoring a model, is weaker: a
program can imitate a terminal. A setting or a workflow button is weaker still.

### 3. Two steps back

|                                    | Step 1                                                                         | Step 2                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Authorized by                      | a first signature                                                              | a second signature                                             |
| Earliest                           | 24 hours after the request                                                     | 28 days after step 1, with at least 20 positions settled since |
| The stop at 30%                    | lifted                                                                         | measured from the restart                                      |
| Half Kelly and Investigate         | **stay on**                                                                    | measured from the restart                                      |
| A new stop at                      | 10% lost since the restart, or 10% of the capital named, whichever comes first | 30% since the restart, as in the policy                        |
| Capital that counts for the limits | no more than the amount named                                                  | all of it                                                      |

Step 2 is never automatic. Without it, step 1's limits stay for good.

In step 1 no call is Actionable, because Investigate stays on. The founder can
still place a paper order by hand, through a confirmed preview.

**The loss limits are never lifted.** A breached daily, weekly or season limit
stops buys until its period ends, even after a restart.

### 4. What is recorded

One new insert-only table, protected against change, deletion and emptying, as
the other record tables are. It holds the request, the signature, its use, and
any cancellation, each with its time and reason, the drawdown and the dollars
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

| Situation                                                                              | Result                                                                                   |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A further loss in step 1                                                               | The stop returns at 10%. The restart is over and cannot be used again.                   |
| A further loss after step 2                                                            | The policy's 10%, 20% and 30% levels apply, measured from the restart.                   |
| A second restart in one season                                                         | Refused.                                                                                 |
| Any ledger event between the request and its use                                       | The request is void. Ask again.                                                          |
| Two requests, or a request and an order, at once                                       | They take the order book's turn, one at a time. The second is checked against the first. |
| The same signature twice                                                               | Refused: the one-time number is unique.                                                  |
| A fee or correction dated before the restart but recorded after it                     | Counts as a loss since the restart.                                                      |
| The founder, or anyone who can stop trading, cancels                                   | The full drawdown applies again at once. Stopping needs no signature and no delay.       |
| The table, key or policy section is missing or cannot be read, or a signature is wrong | The full drawdown applies: stopped.                                                      |

### 7. Why nothing else can set it off

| Attempt                                                   | Why it fails                                                                                                                        |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| A reset, resize, deposit, withdrawal, new or side account | None of them writes a signed request. Between the request and its use, each one voids it.                                           |
| The same after a restart                                  | The drawdown since the restart follows #606's rules, and the named amount caps the capital that counts.                             |
| An agent or the assistant                                 | It has no tool for this and no key. The assistant can only read the status.                                                         |
| A scheduled job                                           | No workflow would have the command. There is no timer that starts or completes a step.                                              |
| Someone with database access                              | Can write a row, but not the founder's signature. (They could still falsify the ledger itself; this proposal does not change that.) |
| A change to the policy file naming another key            | Counts as a loosening: the owner's confirmation and 24 hours. See the limit below.                                                  |

**A limit to know about.** `ownerConfirmed` in the policy file is a word in a
file, not a proof. It is protected by review of each pull request and by the
founder's merge approval. The restart's own signature does not rely on it, but
the choice of key does.

## What it would need

**A policy change, for the founder to approve word for word.** A version 4 equal
to version 3 with this added to `limits`:

```json
"recovery": {
  "accountType": "paper",
  "ownerAddress": "<the founder's public address>",
  "delayHours": 24,
  "validHours": 24,
  "perSeason": 1,
  "stepOneStopPct": 0.1,
  "stepTwoAfterDays": 28,
  "stepTwoMinSettled": 20
}
```

With this note: "Allows one restart a season of the drawdown responses for paper
accounts, each step signed by the owner. The levels, the loss limits and the
recorded drawdown do not change." It loosens the policy, so it needs the owner's
confirmation and takes effect 24 hours after it is recorded.

**Code.**

- `risk/changes.ts` must learn that adding `recovery`, or making any of its
  values easier, is a loosening. **Today it ignores fields it does not know, so
  this version would be accepted without the owner's confirmation.** That has to
  be fixed and tested before the policy version is written.
- One function that decides the responses in force. Sizing, calls, previews,
  orders, the forward simulation, the portfolio view and alerts all use it.
- `risk/responses-read.ts` treats a missing table as "no account, no
  restriction". A missing recovery table must not do that: the read has to fail
  to the full drawdown.

**A migration:** one new table. The next free number is 0094 today.

**Frozen paths: none, if built as described.** `server/src/env.ts` and
`server/package.json` are frozen, so the key's public address goes in the policy
and the command runs by its path instead of an npm script. The settlement
override code is frozen too, so its pattern is copied, not edited.

**Tests, written first:**

- every row of the two tables above, on a real database;
- random histories: without a valid signature the responses never differ from
  today's;
- the full drawdown is the same with and without a restart, in every history;
- the table missing, the key missing, and a wrong, late, early, repeated or
  altered signature;
- a request and an order, a reset and a second request at the same moment.

**Order of work.** #606 comes first: without it, a restart's own drawdown could
be cleared by a reset. The loss limit fix comes before use too. It gives accounts
opened during a season a working season limit, and one gap remains in it: a
breached loss limit can read "ok" while a losing position has no buyers. Step 1
relies on those limits.

## Decisions for the founder

1. **Which option:** A (the stop is final), B or C. Recommended: C.
2. **Total loss:** may a restart follow a 100% loss, or is that final?
   Recommended: allowed, on the same terms.
3. **The values:** 24 hours, one restart a season, a 10% stop in step 1, 28 days
   and 20 settled positions before step 2. They are judgements, not measured.
4. **The key:** a new offline key for this, or the one for settlement overrides.
   Recommended: a new one, so that one lost key does not open both.
5. **The policy text above,** if option C is chosen.
6. **PR #606:** hold it until a mechanism is built, or merge it first. The
   permanent stop is the same with or without it, and the restart needs it.
   Recommended: merge it first, once this proposal is decided.
