# Agent dependency inventory

Readiness plan B1. Written 2026-12-18 from `main` at `528ec538`. It records
how Mantua depends on Claude today, and what would block moving a surface
to another model. Nothing was changed: no model, prompt, route or tool.
Production routing stays on Claude for 2026.

## 1. Provider

- **One provider.** Anthropic is the only LLM provider:
  `@anthropic-ai/sdk ^0.91.1` (`server/package.json`). No OpenAI,
  OpenRouter, AI SDK or gateway is installed or called.
- **Configuration.** `ANTHROPIC_API_KEY` (`server/src/env.ts`) is the only
  setting. Every model id is a constant in code.
- **Privacy draft.** `docs/legal/PRIVACY-POLICY-DRAFT.md` lists OpenAI as a
  vendor. That is stale.

## 2. Surfaces

| Surface                                              | Code                                                                            | Model             | Prompt and version                                           | Tools                                                             | Loop                                                        | Output checks                                                                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------ | ----------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Home chat, "Ask Mantua"                              | `lib/research-chat.ts`, `lib/analyst-sports-tools.ts`, `routes/analyze-chat.ts` | `claude-opus-4-8` | `SYSTEM_PROMPT`, no version id                               | 22: 6 own, 16 shared from the agent's definitions                 | 8 rounds; tools in parallel                                 | Working-notes text filter only                                                                                    |
| Sports Agent                                         | `lib/agent-chat.ts`, `routes/agent-chat.ts`                                     | `claude-opus-4-8` | `SYSTEM_PROMPT`, identified by `forecastModelVersion()` hash | 52 (`RAW_TOOLS`); money tools listed in `agent/execution-gate.ts` | 16 rounds; sequential                                       | `agent/narrative-check.ts`, logged and counted; the text is still shown                                           |
| Analytics assistant (`/api/ops/assistant`, ops)      | `lib/assistant/*`, `routes/assistant.ts`                                        | `claude-opus-5-5` | `assistant/3` (`assistant/prompt.ts`)                        | 24 in the `TOOLS` allow-list; 4 paper actions                     | 20 rounds, 16 calls, one tool at a time; zod-checked inputs | Rule refusals before the model (`rules.ts`), deterministic faithfulness check, one rewrite, then a fallback table |
| Research agents (cron, every 2 h, `RESEARCH_AGENTS`) | `lib/research/agent/*`, `.github/workflows/research-agents.yml`                 | `claude-opus-5-5` | `research-findings/2`, `research-summary/1`                  | 5 read tools                                                      | Budget of 24 calls, 400k tokens, 300 s; fails closed        | Zod output schemas; `checkSummary`                                                                                |
| Support chat                                         | `lib/support/support-chat.ts`                                                   | `claude-opus-5`   | `SUPPORT_SYSTEM_PROMPT`, no version                          | 5 (read, `escalate_to_human`)                                     | 5 rounds                                                    | none                                                                                                              |

Explanations (`lib/explain`), theses (`lib/thesis`) and synthesis
(`lib/synthesis`) make no model calls. They are templates and rules.

Scripts that call the model: `scripts/assistant-eval*.ts`,
`research-run.ts` and `chat-redteam.ts`.

## 3. Separation from the deterministic systems

The model selects tools and writes prose. The numbers come from code:

| Number                                   | Where it is computed                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------- |
| Implied probability, de-vig, consensus   | `lib/odds/*`                                                                    |
| Forecasts                                | frozen model families (`docs/vault/frozen.json`), estimator, Elo                |
| Expected value, costs, liquidity, sizing | `lib/ev`, `lib/costs`, `lib/liquidity`, `lib/sizing`                            |
| Risk, exposure, ledger, P&L              | `lib/risk`, `lib/exposure`, `lib/ledger`, `lib/pnl`                             |
| Settlement                               | `lib/sports/*`, `lib/schedule/market-settle.ts`, the rulebook digest (Track A3) |

The assistant and research prompts forbid computing figures. Research
findings change no model input.

Where model output reaches an action:

1. **Sports Agent money tools** (`execute_trade`, `sell_position`,
   `execute_combo`, `arm_exit`, `execute_basket`, `send`, the job tools).
   `authorizeExecution` requires a single-use confirmation minted from the
   user's own "confirm", a hash of the arguments and a fresh simulation.
   The daily cap and kill switch apply on top.
2. **Autonomous mode.** Under `AGENT_MODE=autonomous`, with a user's
   auto-trade switch on, the model's arguments (stake, legs) execute
   without a per-action confirmation. The default mode is `user_testing`.
3. **Assistant paper actions.** The assistant creates paper previews and
   orders, which the user confirms in the interface.
4. **Home chat qualitative read.** With no price available, the home chat
   may give a "reasoned qualitative read". It is prose, and no number
   enters a forecast row.

## 4. Fallback

- **No model fallback, no provider failover, no credit-specific handling.**
  The SDK's default retries apply.
- **Chats.** They return a generic stream error.
- **Assistant.** It returns 503 `UNAVAILABLE`.
- **Missing key.** It returns 503 `ANTHROPIC_UNAVAILABLE`.
- **Research runs.** They end as `error` or `budget_exceeded`.
- **Running out of credit.** This takes down every surface at once, as on
  2026-12-04.

## 5. Portability blockers

| #   | Blocker                                                                                                                                        | Where                                                                                                  | What a move needs                                                                                                                                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P-1 | Anthropic SDK types inside business logic (`MessageParam`, `Tool`, `ToolUseBlock`, `ToolResultBlockParam`; tools declared with `input_schema`) | `assistant/registry.ts`, `request.ts`, `execute.ts`, `runtime.ts`; `agent-chat.ts`; `research-chat.ts` | Neutral message and tool types, with an adapter per provider                                                                                                                           |
| P-2 | The one seam, `ModelClient`, is typed on Anthropic requests and responses                                                                      | `research/agent/runtime.ts` (reused by the assistant)                                                  | Retype the seam on the neutral types                                                                                                                                                   |
| P-3 | Provider-only features: adaptive thinking, `output_config.effort`, `cache_control`, `stop_reason` values, stream event names                   | assistant, research, both chats                                                                        | Capability flags per provider; the faithfulness check stays the same                                                                                                                   |
| P-4 | Five hard-coded model ids, three generations                                                                                                   | section 2                                                                                              | One configuration per surface, recorded with every answer                                                                                                                              |
| P-5 | Forecast version hash includes the model id and the tool descriptions                                                                          | `agent-chat.ts` `forecastModelVersion()`, `lib/forecast/model-version.ts`                              | Decide whether the language model belongs in the forecast version. If it does not, changing it must not start a new forecast lineage. Owner's decision; it touches the forecast record |
| P-6 | Test fakes shaped like the Anthropic client                                                                                                    | `agent/redteam.ts`, `agent-loop.test.ts`                                                               | Fakes on the neutral seam                                                                                                                                                              |
| P-7 | Chat rows carry no model id or prompt version                                                                                                  | `chat_messages`, `support_tickets`                                                                     | Record both, as `assistant_turns` and `research_runs` already do                                                                                                                       |

**Already portable:** stored conversations are plain role and text, not
provider blocks. The assistant and research runs record model and prompt
version per turn.

## 6. For the 2027 evaluation proposal

- **Hard failures.** Unauthorized execution and critical security failures
  are hard failures under the plan. The red-team harness (`agent/redteam.ts`,
  6 attacks × 3 chats) and the assistant's adversarial questions (13) are
  the existing tests. Both must run unchanged against any candidate.
- **The gateway.** A candidate is compared on the same tools, through a
  Mantua-controlled gateway that implements P-1 to P-3. No production
  routing change and no training happen in 2026.
