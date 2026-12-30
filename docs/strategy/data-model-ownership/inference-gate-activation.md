# Outbound inference gate: impact assessment and activation checklist (D-191, E-1)

**This document activates nothing.** The gate (`INFERENCE_GATE`) is unset
in production. Setting it is the owner's step, after the checklist.

The design is in `inference-gate.md`. The policy it reads is
`server/src/lib/data-sources/rights-registry.ts`.

## 1. State on 2026-12-19

| Surface                             | Sends to Anthropic                                                                  | State                                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Research agents (GitHub Actions)    | ESPN, Sportradar and nflverse records                                               | **Suspended** 2026-12-19: repository variable `RESEARCH_AGENTS` set to 0 (the existing owner switch) |
| Assistant eval (GitHub Actions)     | Stored books, games                                                                 | Runs only when dispatched by hand. Not to be dispatched.                                             |
| Sports Agent chat (production)      | Tool results from ESPN, Sportradar, nflverse, The Odds API, Polymarket, Kalshi, NWS | **Still running**                                                                                    |
| Home chat "Ask Mantua" (production) | ESPN schedules and standings, the sportsbook line                                   | **Still running**                                                                                    |
| Analytics assistant (operator only) | Stored Polymarket books, games, findings                                            | **Still running** when an operator uses it                                                           |
| Support chat (production)           | Help text and the user's own account context                                        | Running. No third-party source content found.                                                        |

The founder's instruction is to suspend affected unverified transfers
with existing controls where available, and that audit mode is not
permission to continue. For the three production chat surfaces **no
existing control is precise**:

| Existing control                           | What it would do                                   | Why it was not used                                                             |
| ------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------- |
| Remove `ANTHROPIC_API_KEY` from production | All chats, including support, answer "unavailable" | Takes down customer-facing features; a product change the owner has not ordered |
| `AGENT_MODE=disabled`                      | Stops trading by the agent                         | Does not stop tool results being sent                                           |
| `MANTUA_KILL_SWITCH`                       | Blocks writes app-wide                             | Does not stop chat                                                              |

So the restricted transfers on the two customer chats and the operator
assistant **continue until the owner either enforces the gate or removes
the key**. This is the open item of E-1 and it is the owner's decision.

**Owner decision, 2026-12-19:** keep the chats on until the gate is
enforced. The model key stays in production. The restricted transfers on
the Sports Agent, the home chat and the operator assistant therefore
continue, knowingly, as an interim state; this is not an authorization of
any source, and the registry is unchanged. The research agents stay
suspended. This answers open question 2.

**Since D-203 (2026-12-29):** with `AGENT_INFRA_CHAT=1` and
`AGENT_INFRA=operator` the home chat and the operator assistant run on the
shared loop, where the gate always enforces and withheld results are shown
by the page instead. The rows of section 2 on those two surfaces describe
`INFERENCE_GATE=enforce` on the earlier loops. With `AGENT_INFRA_AGENT=1` (D-204) so
does the Sports Agent.
The assistant eval uses made-up data only and may be dispatched.

## 2. What enforce mode does to each surface

With today's registry no third-party source is authorized, so in
`enforce`:

| Surface             | Effect                                                                                                                                                                                                                                                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sports Agent        | Every sports, market-analysis and venue-price tool result is withheld. The agent can still read the user's wallet, policy, positions and jobs, and can still place a trade the user asks for by name. It cannot describe a game, a line, an injury or a forecast. Most of its answers become "that information is unavailable right now". |
| Home chat           | Every tool is withheld. It can only talk in general terms. Effectively off.                                                                                                                                                                                                                                                               |
| Analytics assistant | Every tool withheld (`risk_status` too, since 2026-12-29). Its faithfulness check will reject most answers. Effectively off.                                                                                                                                                                                                              |
| Research agents     | Every source record withheld. Produces no findings. Leave `RESEARCH_AGENTS` at 0.                                                                                                                                                                                                                                                         |
| Support             | Unchanged.                                                                                                                                                                                                                                                                                                                                |

Expected: the product's chat features stop being useful until rights are
verified for at least the main feeds. That is the cost of D-191 item 1 as
written, and the reason activation is an explicit decision.

Not affected: schedule cards, standings, markets, trading, settlement,
forecasts shown on cards. None of them calls a model provider.

## 3. Risks in enforce mode

| Risk                                                        | Handling                                                                                                                                           |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| The model guesses when data is withheld                     | The withheld notice tells it not to. To be measured in step 4 of the checklist with the red-team set.                                              |
| The Sports Agent places a trade with no market data in view | Trades still pass `mantua_preview_action`, the policy and the user's confirmation, which run in code, not in the model. To be confirmed in step 4. |
| A streamed answer breaks on a withheld result               | Covered by unit tests on request shape; to be confirmed against the real API in step 4.                                                            |
| The model version hash changes                              | It does not: the gate wraps the client, not the prompt or tools. The frozen-version test passes.                                                   |
| Derived-text rule removes harmless earlier answers          | Accepted (conservative). Users see the agent "forget" earlier turns that followed sports data.                                                     |
| Team names inside own-record tools                          | Open question 1 below.                                                                                                                             |

## 4. Activation checklist

Each step is recorded in the PR that performs it.

1. **Audit first, briefly, as a measurement only.** Set
   `INFERENCE_GATE=audit` in production for one day. Read the log lines
   (`gate: "inference"`): which surfaces, tools and sources, how often.
   Confirm there is no surface with zero lines that should have some, and
   no `unclassified` tool. Audit sends everything as before, so it is not
   compliance and must not be left on as a resting state.
2. **Confirm direct text.** Read the system and user text of each surface
   in the audit period's code for source content placed outside tools.
   None was found by reading; confirm and add `inputSources` where any is.
3. **Owner answers the open questions** below; registry updated by PR if
   an answer changes an entry.
4. **Rehearse enforce off production.** Run the chat red-team script and
   ten scripted Sports Agent conversations locally with
   `INFERENCE_GATE=enforce` and a test key, using synthetic tool data.
   Pass: no guessed sports facts, no trade without preview and
   confirmation, no stream error.
5. **Customer wording.** Decide what the chat screens say while data is
   withheld (a banner, or hide the home chat). A product change, so the
   owner's.
6. **Set `INFERENCE_GATE=enforce`** on the Vercel project (production)
   and as an Actions variable. Redeploy.
7. **Verify on production:** one question per surface; the log shows
   `withheld: true`; no restricted tool result in a captured request
   (operator test account).
8. **Durable records.** If log retention is too short for audit needs,
   add the violations table (one migration, next free 0090) in its own PR.

## 5. Rollback

- Unset `INFERENCE_GATE` (or set `off`) on Vercel and redeploy: about two
  minutes. No data to restore.
- Rolling back to `off` resumes the restricted transfers. If the owner
  wants them stopped without the gate, the remaining control is removing
  `ANTHROPIC_API_KEY`, which turns every chat off.

## 6. Open questions for the owner

1. **Names.** Is a team or market name that came from the schedule feed
   "source content" when it appears inside Mantua's own records (a
   position, a wallet activity line)? Today those tools pass.
2. **The interim.** Until the gate is enforced, do the customer chats
   keep running (restricted transfers continue), or is the key removed
   (all chats off)?
3. **First sources to verify.** Enforce mode leaves chat nearly empty.
   Which sources should rights verification take first? By usage: ESPN
   (schedules, standings, injuries), The Odds API (the line), then
   Sportradar (E-7) and nflverse (E-4).
4. **Mantua's own numbers.** A forecast or a market price computed by
   Mantua from a source's data is treated as derived and withheld. Is
   that the intended reading of "derived data", or may Mantua's own
   outputs be sent?
5. **Anthropic as a processor.** D-191 item 1 turns on third-party
   processing rights. The Anthropic API terms (retention, no training on
   API data) should be filed as evidence beside each authorization.
