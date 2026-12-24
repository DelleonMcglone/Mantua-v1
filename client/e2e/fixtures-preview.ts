import type { Page, Route } from "@playwright/test";
import type { Preview, RoutingRun } from "../src/features/trade-preview/preview-core.ts";

/**
 * Task 028 — a trade preview as the server returns it (a Pass on a
 * Dolphins contract, nine sections, numbers with their sources), and the
 * scripted preview API. The screen shows these numbers as they are.
 */
const n = (
  key: string,
  label: string,
  value: number | null,
  unit: Preview["sections"][number]["numbers"][number]["unit"],
  task: string,
) => ({
  key,
  label,
  value,
  unit,
  source: { task, path: key },
});

export const PREVIEW: Preview = {
  id: "pv-e2e-1",
  createdAt: Date.parse("2026-11-29T17:00:00Z"),
  expiresAt: Date.parse("2099-01-01T00:01:00Z"),
  settingsVersion: 1,
  input: { contractId: "tok-mia", accountId: "paper-a", kind: "limit", limitPrice: 0.42, size: 10 },
  callNotice: "Mantua's call is Pass, not Actionable: no approved signal (D-163)",
  call: "Pass",
  sections: [
    {
      id: "what",
      title: "What you're buying",
      numbers: [n("payout_per_contract", "Pays per contract if it wins", 1, "usd", "Task 013")],
      notes: ["moneyline market: Dolphins (buy), on polymarket."],
      warnings: ["Non-standard rule: A tie pays 50¢ per contract."],
    },
    {
      id: "call",
      title: "Mantua's call: Pass",
      numbers: [],
      notes: ["Reason: no approved signal (D-163)"],
      warnings: [],
    },
    {
      id: "price",
      title: "Price",
      numbers: [
        n("average_fill", "Average fill for this size", 0.42, "price", "Task 012"),
        n("worst_price", "Worst price for this size", 0.42, "price", "Task 012"),
        n("mid", "Mid", 0.41, "price", "Task 012"),
      ],
      notes: ["Liquidity: thin (Task 017)."],
      warnings: [],
    },
    {
      id: "size",
      title: "Size",
      numbers: [
        n("chosen_size", "Your size", 10, "contracts", "Task 028 input"),
        n("recommended_size", "Recommended size", 0, "contracts", "Task 018"),
      ],
      notes: ["The recommendation was set by: no_trades (Task 018)."],
      warnings: [
        "Your size differs from the recommendation: see what set the recommendation above.",
      ],
    },
    {
      id: "money",
      title: "Money at risk",
      numbers: [
        n("total_cost", "Total cost", 4.27, "usd", "Task 018"),
        n("max_loss", "Maximum loss", 4.27, "usd", "Task 018"),
        n("max_payout", "Maximum payout", 10, "usd", "Task 018"),
      ],
      notes: [],
      warnings: [],
    },
    {
      id: "ev",
      title: "Expected value",
      numbers: [
        n("net_ev", "Net expected value", -0.27, "usd", "Tasks 014–016"),
        n("break_even", "Break-even payout probability", 0.427, "probability", "Task 018"),
      ],
      notes: ["Label: no approved signal (Task 014)."],
      warnings: [],
    },
    {
      id: "costs",
      title: "Costs",
      numbers: [
        n("fees", "Fees", 0.07, "usd", "Task 016"),
        n("spread", "Spread", 0.05, "usd", "Task 016"),
      ],
      notes: [],
      warnings: [],
    },
    {
      id: "risks",
      title: "Risks",
      numbers: [],
      notes: ["Robustness: not applicable (Task 019)."],
      warnings: [],
    },
    {
      id: "portfolio",
      title: "Portfolio impact",
      numbers: [
        n("available_after", "Available capital, after the trade", 9995.73, "usd", "Task 024"),
      ],
      notes: [],
      warnings: [],
    },
  ],
  blocked: [],
  needsPassAcknowledgement: true,
  confirm: { side: "buy", size: 10, limitPrice: 0.42, totalCostUsd: 4.27, maxLossUsd: 4.27 },
  refreshedFrom: null,
  changes: [],
  live: false,
};

const change = (
  key: string,
  label: string,
  unit: "usd" | "share",
  proposed: number | null,
  current: number | null,
) => ({ key, label, unit, proposed, current, noAction: current });

/** Plan B2 — the preview as the server sends it with the owner's switch on. */
export const PREVIEW_WITH_CHANGE: Preview = {
  ...PREVIEW,
  portfolioChange: {
    status: "available",
    asOf: Date.parse("2026-11-29T17:00:01Z"),
    accounts: 2,
    change: { addedCostUsd: 4.27 },
    rows: [
      change("worst_case", "Loss if every game goes wrong", "usd", 106.77, 102.5),
      change("bad_week", "Bad-week loss", "usd", null, null),
      change("largest_game", "Largest game's share of what can be lost", "share", 0.96, 1),
    ],
    ledger: {
      equityUsd: 9995.002501,
      parts: [
        { name: "available", usd: 9897.5 },
        { name: "open positions (at value)", usd: 97.502501 },
      ],
    },
    tradeoffs: [
      {
        topic: "worst case",
        text: "If every event goes against the portfolio, the loss goes from $102.5 to $106.77.",
      },
    ],
    responses: [],
    notes: [
      "At least one game has no usable probabilities, so figures that need them are not available.",
    ],
    optimizer: "Portfolio optimizer: no action. Reason: no approved signal (D-163)",
  },
};
/** The same preview when the paper account's risk state cannot be read. */
export const PREVIEW_CHANGE_UNAVAILABLE: Preview = {
  ...PREVIEW,
  portfolioChange: {
    status: "unavailable",
    asOf: Date.parse("2026-11-29T17:00:01Z"),
    reason: "the account's risk state is unknown: a mark is stale or missing",
    optimizer: null,
  },
};

/** Plan B3: a stored simulated routing run, as the server sends it. */
export const ROUTING_RUN: RoutingRun = {
  label: "Simulation",
  status: "partly_filled",
  reason: "the recorded book did not hold the whole size within the limit",
  at: Date.parse("2026-11-29T17:00:20Z"),
  book: { snapshotId: 7, receivedAt: Date.parse("2026-11-29T16:59:58Z") },
  venue: "polymarket",
  requested: 10,
  routed: 10,
  filled: 8,
  limitPrice: 0.42,
  averagePrice: 0.4125,
  feesUsd: 0.0969,
  totalUsd: 3.3969,
  fills: [
    { price: 0.41, contracts: 6, feeUsd: 0.07257 },
    { price: 0.42, contracts: 2, feeUsd: 0.02433 },
  ],
  notes: ["Only one venue's prices are recorded, so there was one venue to route to."],
};

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

/** Script the preview API; returns the bodies the screen sent. */
export async function mockPreviewApi(
  page: Page,
  preview: Preview = PREVIEW,
  /** What the server answers when the screen asks for the portfolio change. */
  change: unknown = null,
  /** Plan B3: what the server answers about simulated routing; without it the server offers none */
  routing?: { stored?: RoutingRun; refuses?: string },
): Promise<{ sent: { path: string; body: unknown; auth: string | null }[] }> {
  const sent: { path: string; body: unknown; auth: string | null }[] = [];
  await page.route("**/api/ops/preview**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    sent.push({
      path,
      body: req.postDataJSON() as unknown,
      auth: req.headers()["authorization"] ?? null,
    });
    if (path.endsWith("/portfolio-change"))
      return change === null ? json(route, { error: "not found" }, 404) : json(route, change);
    if (path.endsWith("/confirm"))
      return json(
        route,
        {
          status: "placed",
          orderId: "12",
          reasons: [],
          ...(routing ? { simulatedRouting: true } : {}),
        },
        201,
      );
    if (routing && path.endsWith("/routing")) {
      if (req.method() === "GET") return json(route, { run: routing.stored ?? null });
      return routing.refuses
        ? json(route, { error: routing.refuses, code: "CONFLICT" }, 409)
        : json(route, { run: ROUTING_RUN });
    }
    if (path.endsWith("/refresh"))
      return json(
        route,
        {
          ...preview,
          id: "pv-e2e-2",
          refreshedFrom: PREVIEW.id,
          input: { ...PREVIEW.input, size: 8 },
          confirm: { ...PREVIEW.confirm, size: 8 },
          changes: [{ key: "input.size", label: "Your size", before: 10, after: 8 }],
        },
        201,
      );
    if (path.endsWith("/abandon")) return json(route, { abandoned: PREVIEW.id });
    return json(route, preview, 201);
  });
  return { sent };
}
