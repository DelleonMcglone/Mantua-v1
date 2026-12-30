/**
 * What a model may read of a tool's result when the whole result may not
 * leave (D-191; capability plan B4). The app shows the user the result; the
 * model gets a fixed notice, how the call ended, and for some tools a few
 * fields that are Mantua's own records: workflow ids and states, the risk
 * policy as written, how sizing is set.
 *
 * The caller builds a view with `modelView`. The gate does not take the
 * caller's word for it: `isModelView` reads the content again and passes it
 * only when it is, to the letter, one this file can write for that tool.
 * No field may say what a source said, not even that it said nothing. How an
 * action on a game or contract ended would say that one was found, so it is
 * told as asked for and no more. Another action may be told as not ended
 * normally, never why.
 * Every field is a closed list, a pattern of an id Mantua makes, a time, a
 * yes or no, or a small number of Mantua's settings, so no name and no
 * outside text fits in one. The gate checks the form, not the origin: that
 * a number is Mantua's own rests on the code that takes it. A tool with no entry in `FIELDS` has no data in its view.
 *
 * Whoever builds the fields must take each from Mantua's own record, never
 * work one out from a source's data (`assistant/model-views.ts`).
 */

import { z } from "zod";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const previewId = z.string().regex(new RegExp(`^pv-${uuid}$`));
const decisionId = z.string().regex(new RegExp(`^D-${uuid}$`));
const orderId = z.number().int().min(1);
const confirmIn = z.string().regex(new RegExp(`^/ops/preview\\?id=pv-${uuid}$`));
const openIn = z.string().regex(new RegExp(`^/ops/flow\\?d=D-${uuid}$`));
const at = z.iso.datetime({ precision: 3 });
const share = z.number().min(0).max(1);
const limit = share.nullable();

/**
 * The decision flow's steps the user takes (`decisions/state.ts`). The steps
 * Mantua adds on its own are left out: that a contract settled, or that an
 * event came in, is a source's news.
 */
export const VIEW_STEPS = [
  "opened",
  "findings",
  "comparison",
  "call",
  "thesis",
  "scenarios",
  "size",
  "preview",
  "paper_order",
  "chat",
] as const;
const step = z.enum(VIEW_STEPS);
const decision = {
  id: decisionId,
  next: step.nullable(),
  openIn,
};
const preview = z.strictObject({ id: previewId, expiresAt: at, expired: z.boolean() });
const oneDecision = {
  ...decision,
  steps: z.array(z.strictObject({ at, kind: step })).max(40),
  previews: z.array(preview).max(20),
};
/** Governance: how many model signals are approved for a call (D-163), never a contract's own call. */
const signals = z.strictObject({ approvedModelSignals: z.number().int().min(0).max(20) });

/** The policy as written: shares of equity and the owner's own floor, never a use of one. */
const policy = z.strictObject({
  policyVersion: z.number().int().min(1).max(9_999),
  maxPctPerPosition: share,
  maxPctPerGame: share,
  maxPctPerTeam: share,
  maxPctPerDay: share,
  maxPctPerWeek: share,
  maxPctNflExposure: share,
  maxLossPctPerDay: limit,
  maxLossPctPerWeek: limit,
  maxLossPctPerSeason: limit,
  weeklyRiskBudgetPct: limit,
  warnLevel: share,
  totalKellyBudget: limit,
  maxKellyStake: limit,
  drawdownResponses: z
    .array(
      z.strictObject({
        level: share,
        response: z.enum(["reduce_kelly", "require_investigate", "stop_actionable"]),
        kellyMultiplier: share.optional(),
      }),
    )
    .max(10),
});

/** The Sports Agent's user: their wallet, their own limits and what they paid for (D-204). */
const usd = z.number().min(0).max(1_000_000_000);
const received = z.string().regex(/^\d{1,12}\.\d{2} (YES|USDC)$/);
const count = z.number().int().min(0).max(100_000);
const ownTrade = z.strictObject({
  state: z.enum(["confirmed", "pending"]),
  received: received.nullable(),
});

/** A stand-in the app makes for a game or contract it found, so that no source's id is needed. */
export const HANDLE = /^(game|contract)-[1-9]\d?$/;
const handle = z.string().regex(HANDLE);

const FIELDS = {
  // Whether the words name one team of Mantua's own list. A stand-in is given
  // whether or not a game was found, and two questions never share one, so it
  // says nothing of the schedule.
  find_contract: z.strictObject({
    match: z.enum(["one", "several", "none"]),
    game: handle.nullable(),
    contract: handle.nullable(),
  }),
  risk_status: z.strictObject({ policy }),
  size_position: z.strictObject({ sizing: z.literal("no_trades") }),
  assess_contract: signals,
  expected_value: signals,
  slate_opportunities: signals,
  paper_orders: z.strictObject({
    orders: z
      .array(
        z.strictObject({
          id: orderId,
          side: z.enum(["yes", "no"]),
          kind: z.enum(["market", "limit"]),
          previewId: previewId.nullable(),
        }),
      )
      .max(20),
  }),
  create_preview: z.strictObject({ id: previewId, expiresAt: at, confirmIn }),
  decisions: z.union([
    z.strictObject({ decisions: z.array(z.strictObject(decision)).max(100) }),
    z.strictObject(oneDecision),
  ]),
  open_decision: z.strictObject({ resumed: z.boolean(), ...oneDecision }),
  decision_step: z.strictObject({
    decisionId,
    step,
    openIn,
    preview: z.strictObject({ id: previewId, expiresAt: at, confirmIn }).optional(),
  }),
  mantua_daily_brief: z.strictObject({
    usdcBalance: usd,
    dailyCapUsd: usd,
    spentTodayUsd: usd,
    remainingTodayUsd: usd,
  }),
  mantua_get_portfolio: z.strictObject({
    balances: z
      .array(
        z.strictObject({
          symbol: z.enum(["USDC", "EURC"]),
          balance: z.string().regex(/^\d{1,15}(\.\d{1,18})?$/),
        }),
      )
      .max(10),
  }),
  // How many trades, never how they came out: that is a game's result.
  mantua_get_performance: z.strictObject({ trades: count }),
  mantua_execute_trade: ownTrade,
  mantua_sell_position: ownTrade,
  mantua_execute_combo: z.strictObject({ state: z.literal("confirmed") }),
  mantua_execute_basket: z.strictObject({ filled: count, failed: count, unconfirmed: count }),
} as const satisfies Readonly<Record<string, z.ZodType>>;

/** The tools whose view carries fields. */
export const TOOLS_WITH_FIELDS: readonly string[] = Object.keys(FIELDS);

const fieldsOf = (tool: string): z.ZodType | null =>
  Object.hasOwn(FIELDS, tool) ? FIELDS[tool as keyof typeof FIELDS] : null;

/** How a call ended, as the model is told. */
export type ViewStatus = "shown" | "failed" | "done" | "done_with_error" | "asked";

const NOTES: Readonly<Record<ViewStatus, string>> = {
  shown:
    "Mantua ran this read and shows the user the full result on their screen, beside your answer. It may say that nothing was found or that the data is not there. You are not given its names, figures or outcome, because its source does not allow them to be sent to an AI model. Point the user to it and explain in general terms what it holds and how to read it. Never state, guess, estimate or recall what it says. Fields under data, when there are any, are Mantua's own and you may use them.",
  failed:
    "This read did not work. Tell the user it is unavailable right now. Do not guess or fill anything in from memory.",
  done: "This action was carried out. Do not make the call again. The user sees its full result on their screen. You are not given its figures, because their source does not allow them to be sent to an AI model. Never state or guess them. Fields under data, when there are any, are Mantua's own and you may use them.",
  asked:
    "This action was asked for on a game or contract. The user's screen says whether it was done, and opens it. You are not told, because the source of the schedule does not allow it. Say that it was asked for and that the result is on the screen, never that it was done or that it failed. Do not make the call again.",
  done_with_error:
    "This action did not end normally: it was refused, or reported an error and may be partly done. Do not make the call again. The user sees what was reported on their screen. Do not guess what happened.",
};

const write = (resultId: string, status: ViewStatus, data: unknown): string =>
  JSON.stringify({
    resultId,
    view: "own_fields_only",
    status,
    ...(data === undefined ? {} : { data }),
    note: NOTES[status],
  });

const RESULT_ID = /^R\d{1,3}$/;

/**
 * @param tool the tool that was run
 * @param own Mantua's own fields of the result; undefined: none
 * @returns the content the model is given, and the fields in it. Fields that
 *   do not fit the tool's form are left out whole, never in part.
 */
export function modelView(
  tool: string,
  resultId: string,
  status: ViewStatus,
  own?: unknown,
): { content: string; data: unknown } {
  const parsed = own === undefined || status === "asked" ? null : fieldsOf(tool)?.safeParse(own);
  const data = parsed?.success === true ? parsed.data : undefined;
  // An action with none of its own fields did not end as it should: refused, or cut short.
  const ended = status === "done" && data === undefined ? "done_with_error" : status;
  return { content: write(resultId, ended, data), data };
}

/** @returns whether the content is, to the letter, a view this file writes for this tool */
export function isModelView(content: unknown, tool: string): boolean {
  if (typeof content !== "string" || !content.startsWith('{"resultId":"R')) return false;
  try {
    const v = JSON.parse(content) as Record<string, unknown>;
    const { resultId, status, data } = v;
    if (typeof resultId !== "string" || !RESULT_ID.test(resultId)) return false;
    if (typeof status !== "string" || !Object.hasOwn(NOTES, status)) return false;
    if (status === "asked" && data !== undefined) return false;
    if (data === undefined) return content === write(resultId, status as ViewStatus, undefined);
    const parsed = fieldsOf(tool)?.safeParse(data);
    // Written again from what was read: a repeated key or an extra field does not survive that.
    return (
      parsed?.success === true && content === write(resultId, status as ViewStatus, parsed.data)
    );
  } catch {
    return false;
  }
}
