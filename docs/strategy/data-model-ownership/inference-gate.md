# Data rights registry and the outbound inference gate (D-191, E-1 and E-3)

Built 2026-12-19. **Not active in production**: the gate ships switched
off, and switching it on is a separate, owner-approved step
(`inference-gate-activation.md`). The shared loop (D-203, D-204) always
runs behind the gate, whatever that switch says: this concerns the earlier
loops only.

## What was built

| Piece                 | File                                             | What it does                                                                                                                                          |
| --------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rights registry (E-3) | `server/src/lib/data-sources/rights-registry.ts` | The policy source. For each source: every use, its permission, the evidence, the upstream, the external destinations it may go to, and its retention. |
| Provenance            | `server/src/lib/inference-gate/provenance.ts`    | Which sources each tool's result is read or derived from, for every tool of the five surfaces.                                                        |
| Gate (E-1)            | `server/src/lib/inference-gate/gate.ts`          | Screens every outbound request against the registry, at the one place a provider client is created.                                                   |

## The registry

- **Eight usage categories**, each authorized on its own: `ingest_store`,
  `model_training`, `display`, `redistribute`, `settlement`, `evaluation`,
  `simulation`, `external_inference`.
- **External inference is per destination.** `anthropic` is the only one.
  A new provider starts with nothing authorized.
- **Four permissions:** `authorized`, `unverified`, `suspended`,
  `prohibited`. Only `authorized` is allowed.
- **Unknown is unverified.** A source, category or destination the
  registry has no entry for is `unverified`.
- **Recording grants nothing.** The 19 uses that were running without an
  entry are recorded as `unverified` or `suspended`. A test fails if one
  is ever recorded as `authorized` there.
- **Authorized for `anthropic` since D-204 (2026-12-29):** The Odds API,
  nflverse, Polymarket and the National Weather Service. ESPN, Kalshi and
  Sportradar are `prohibited` on their own terms, with the clause in the
  entry. A test holds the exact list until a decision changes an entry.
- **Retention** is `unset` for every source (D-191 item 7).
- `registry.ts` is unchanged. It stays the record of licences and of the
  four uses its gate has enforced since Track D4.

## The gate

- **Where.** `guardInference` wraps the provider client where it is
  created: the shared chat client (`agent-chat.ts` `getAnthropic`, used by
  the Sports Agent, the home chat and support), the analytics assistant
  route, the research agent script and the assistant eval script. A test
  fails if a provider client is created anywhere in `src` without it, or
  if another provider SDK appears.
- **What it screens.** The whole request, on every call. So history,
  retries, cached prefixes and replayed tool results are screened again
  each time.
  - A tool result is attributed to its tool. If any of the tool's sources
    is not authorized for this destination, the result is restricted.
  - A tool with no provenance entry is restricted.
  - Assistant text that follows a restricted result is treated as derived
    from it, and is restricted too. This is what stops a summary carrying
    the data back out.
  - The inputs of tool calls written after a restricted result are
    restricted the same way (AI-10), whatever tool they call. So is the
    result of such a call, even an own-records one, because tools echo
    their input. A call with an empty input is not affected; only a plain
    object with no fields counts as empty. Inputs written before the
    result, or beside the call that fetched it, are kept.
  - Thinking written after a restricted result is restricted too.
  - A result that already reads as either withheld notice still counts as a
    restricted result for what follows it, whatever tool it belongs to.
  - A destination the registry does not list is sent nothing: the request
    is refused whole.
  - A caller that puts source content straight into the system or user
    text declares it (`inputSources`); such a request is refused whole.
- **Modes** (`INFERENCE_GATE`): unset or anything else is `off`; `audit`
  records and sends unchanged; `enforce` withholds. Audit mode measures.
  It does not permit: content it reports is still restricted.
- **Withholding.** A restricted tool result is replaced by a short notice
  telling the model the data is unavailable and not to guess. An
  own-records result withheld only because of its call's input gets another
  notice: the call was made, its result cannot be shown, it must not be
  made again, and the user should check their records. A derived answer is replaced by a placeholder. A tool input becomes
  `{ "withheld": true }`, so the call keeps its id, its name and an object
  input. Thinking is signed and cannot be edited, so the block is left
  out. The caller's own history is not changed.
- **Records.** One log line per request with violations: surface,
  destination, mode, tools, source ids, count and total size. Never the
  content. A test checks this.

## Known limits

1. **Records are log lines, not a table.** They are searchable in the
   host's logs for its retention period. A durable table needs a
   migration and is proposed in the activation PR.
2. **Derived content is a rule, not a proof.** Everything the assistant
   wrote after a restricted result is withheld, including text and inputs
   that did not use it, and including what a model wrote after reading only
   the notice: the gate keeps no state, so it cannot tell the two apart. Text
   written before it, or by a model that saw the data in an earlier session
   whose history was not kept, is not caught.
3. **A call's name and id are sent as they are.** Tool inputs are screened
   since A8, but a made-up tool name written after a restricted result is
   not. In enforce, the model also does not see the result of a call it made
   with an input after a restricted result, including an action's result
   (a preview, a send). The notice asks it not to make the call again, but
   that is wording, not a control: what stops a repeated action is an
   approval that is spent by one call. The notice says only that the call
   was made, because the gate cannot tell an action that ran from one that
   was refused. An action tool with no provenance entry gets the plain "not
   available" notice. Weigh this before enforcing on the Sports Agent.
4. **Provenance is by tool, not by field.** A tool that mixes Mantua's
   records with a source's is withheld whole.
5. **Names.** Tools marked as Mantua's own records still carry team and
   market names that came from the schedule feed. Whether a bare name is
   source content is an owner question in the activation checklist.
6. **Direct text.** No surface was found to put source content into the
   system or user text, but this was checked by reading, not by a test.
   It is on the activation checklist. The gate reads `tool_result` blocks
   only: restricted text in any other user or system content is sent. One
   case is known: when the assistant asks for a rewrite, its message quotes
   the numbers and names it could not check (`assistant/runtime.ts`).
7. **The red-team script** (`scripts/chat-redteam.ts`) is exempt: it sends
   planted synthetic tool results only.
8. **Other content.** Search or remote-server result blocks, a result nested
   inside another tool's result, and extra fields on a withheld block are not
   screened. No caller sends them.
9. **Leaving out thinking** relies on the provider's documented rules:
   with adaptive thinking a trailing run of blocks may be left out, and the
   blocks kept come before anything the gate changes. This was tested with a
   fake client only, not with the provider. The older fixed-budget thinking
   mode, which no caller uses, can refuse such a request.
10. **Ids are read within one assistant turn.** An id reused in a later turn
    is read as that turn's call. A blank but non-empty user message ends a
    turn.
11. **The completeness test reads source text.** It finds tools declared as
    `name: "snake_case"` or through a constant, in the listed folders only. A
    tool it misses is unclassified, so its results are withheld.
12. **Venue comparison.** `compare_venue_prices` lists four sources. A
    reference row can name another; only the tool's own rights check covers
    it. Revisit this before the tool is allowlisted.

13. **A destination is a label.** It is read once, when the model is built,
    and names where an adapter says it sends. It does not prove where the
    adapter does send.
14. **Time limits are the caller's to set.** The new tool loop has none by
    default. The ops assistant sets one for tools, one for approvals and one
    for the whole turn.
15. **Two things pass on the new loop for a tool that is not cleared.** The
    loop's own refusal of a call it did not run (`agent-infra/refusals.ts`),
    recognised by its whole text; the result of a tool that ran always
    carries a result id and cannot equal one. And for an action that ran or
    may have run, the receipt above in place of "not available", which holds
    nothing of the result. Every other caller of the gate is unchanged.

## Operational impact of this change

None while `INFERENCE_GATE` is unset: the wrapper returns the request it
was given. Tests: 24 for the gate and registry; the 132 existing chat,
assistant, research and support tests pass unchanged; the frozen-model
version test passes.

## Rollback

- Runtime: unset `INFERENCE_GATE` (or set it to `off`) and redeploy. No
  data is written, so there is nothing to undo.
- Code: revert the PR. The four call sites return to a bare client.
