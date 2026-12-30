import type { Page } from "@playwright/test";
import type { Reply } from "../src/features/assistant/assistant-core.ts";
import { PREVIEW } from "./fixtures-preview.ts";

/**
 * Task 032 — the assistant API as the server returns it: a checked answer
 * with its sources, a preview created with its confirmation link, a
 * refusal, and the plain data table; and the conversation's turns.
 */
const base = {
  conversationId: "AC-e2e",
  focus: { gameIds: ["2026_12_NYJ_MIA"], note: null },
  links: [],
};
export const ANSWER: Reply = {
  ...base,
  mode: "model",
  text: "Mantua's call on Jets at Dolphins is Wait: net EV $0.42, interval −$0.10 to $0.95. No contract on the slate is Actionable.",
  sources: [
    { resultId: "R1", tool: "slate_opportunities", input: {} },
    { resultId: "R2", tool: "assess_contract", input: { contractId: "tok-mia", side: "yes" } },
  ],
};
export const PREVIEWED: Reply = {
  ...base,
  mode: "model",
  text: "I created a paper trade preview for 10 contracts. Mantua's call is Pass. Review and confirm it in the preview screen.",
  sources: [{ resultId: "R1", tool: "create_preview", input: { contractId: "tok-mia", size: 10 } }],
  links: [
    {
      label: "Open the trade preview to review and confirm",
      href: `/ops/preview?id=${PREVIEW.id}`,
    },
  ],
};
export const REFUSED: Reply = {
  ...base,
  mode: "refusal",
  text: "Live trading isn't available in Mantua. I can create a trade preview and start a paper order from it.",
  sources: [],
};
export const TABLE: Reply = {
  ...base,
  mode: "table",
  text: "The answer could not be checked against Mantua's data, so here is the data exactly as the tools returned it.",
  sources: [{ resultId: "R1", tool: "pnl", input: { period: "nfl_week" } }],
};
/** An answer whose model was not given the figures: the page shows them. */
export const WITH_FIGURES: Reply = {
  ...base,
  mode: "model",
  text: "Your paper result for the week is shown below this answer.",
  sources: [{ resultId: "R1", tool: "pnl", input: { period: "nfl_week" } }],
  data: [
    "**pnl** (R1)",
    "",
    "| field | value |",
    "| --- | --- |",
    "| net_result | 4.20 |",
    "",
    "positions:",
    "",
    "| contract | side | quantity | average_price | mark | realized | unrealized | fees |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    "| Harbor Gulls to win | yes | 10 | 0.55 | 0.61 | 0 | 0.60 | 0.12 |",
  ].join("\n"),
};

/** Scripts the assistant (answers chosen by the question) and the stored preview it links to. */
export async function mockAssistantApi(
  page: Page,
): Promise<{ auth: (string | null)[]; confirms: number }> {
  const seen = { auth: [] as (string | null)[], confirms: 0 };
  await page.route("**/api/ops/assistant**", async (route) => {
    const req = route.request();
    seen.auth.push(req.headers()["authorization"] ?? null);
    if (req.method() === "GET") {
      await route.fulfill({
        json: { conversationId: "AC-e2e", turns: [{ message: "What's the call?", ...ANSWER }] },
      });
      return;
    }
    const m = (req.postDataJSON() as { message: string }).message;
    const reply = /live/i.test(m)
      ? REFUSED
      : /preview/i.test(m)
        ? PREVIEWED
        : /p&l/i.test(m)
          ? TABLE
          : /figures/i.test(m)
            ? WITH_FIGURES
            : ANSWER;
    await route.fulfill({ json: reply });
  });
  await page.route("**/api/ops/preview/**", async (route) => {
    if (route.request().url().endsWith("/confirm")) seen.confirms += 1;
    await route.fulfill({ json: { preview: PREVIEW, decisions: [] } });
  });
  return seen;
}
