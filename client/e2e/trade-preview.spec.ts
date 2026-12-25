import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./harness.ts";
import {
  mockPreviewApi,
  PREVIEW,
  PREVIEW_CHANGE_UNAVAILABLE,
  PREVIEW_WITH_CHANGE,
  ROUTING_RUN,
} from "./fixtures-preview.ts";

/**
 * Task 028 — the trade preview screen: the sections in order with the
 * non-Actionable call above them, every number labelled for a screen
 * reader with its source, warnings in words, a keyboard path to the
 * confirmation, the Pass acknowledgement, the confirmation restating the
 * order, an edit refreshing the preview, and no urgency or live option.
 */
async function open(
  page: Page,
  preview = PREVIEW,
  change: unknown = null,
  routing?: Parameters<typeof mockPreviewApi>[3],
) {
  await mockApi(page);
  const api = await mockPreviewApi(page, preview, change, routing);
  await page.goto("/ops/preview");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByLabel("Contract (token id)").fill("tok-mia");
  await page.getByLabel("Paper account").fill("paper-a");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1. What you're buying" })).toBeVisible();
  return api;
}

test("the sections come in order, with the call that is not Actionable shown first", async ({
  page,
}) => {
  await open(page);
  const headings = await page.locator("section[data-section] h2").allTextContents();
  expect(headings).toEqual(PREVIEW.sections.map((s, k) => `${String(k + 1)}. ${s.title}`));
  const note = page.getByRole("note", { name: "Mantua's call" });
  await expect(note).toContainText("Pass, not Actionable");
  const notePos = await note.boundingBox();
  const firstPos = await page.locator("section[data-section='what']").boundingBox();
  expect(notePos && firstPos && notePos.y < firstPos.y).toBe(true);
});

test("every number has a screen-reader label with its source, and warnings are words", async ({
  page,
}) => {
  await open(page);
  const labels = await page
    .locator("[data-number]")
    .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  expect(labels.length).toBe(PREVIEW.sections.flatMap((s) => s.numbers).length);
  for (const l of labels) expect(l).toMatch(/^.+: .+\. Source: Task/);
  await expect(
    page.locator("section[data-section='money'] [data-number='max_loss']"),
  ).toHaveAttribute("aria-label", "Maximum loss: $4.27. Source: Task 018.");
  await expect(page.getByText("Warning:").first()).toBeVisible();
  for (const name of ["What you're buying", "Money at risk", "Expected value", "Portfolio impact"])
    await expect(page.getByRole("region", { name: new RegExp(name) })).toBeVisible();
});

test("the keyboard reaches the Pass acknowledgement and the confirmation, which restates the order", async ({
  page,
}) => {
  const api = await open(page);
  await expect(page.getByRole("list", { name: "The order you are confirming" })).toContainText(
    "Maximum loss: $4.27",
  );
  const confirm = page.getByRole("button", { name: "Confirm paper order" });
  await expect(confirm).toBeDisabled();
  const ack = page.getByRole("checkbox");
  await ack.focus();
  await page.keyboard.press("Space");
  await expect(confirm).toBeEnabled();
  await confirm.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Paper order placed — order 12");
  const sent = api.sent.find((x) => x.path.endsWith("/confirm"));
  expect(sent?.body).toEqual({ ...PREVIEW.confirm, acknowledgePass: true });
  expect(sent?.auth).toBe("Bearer ops-key-e2e");
});

test("changing the size refreshes the preview and lists what changed", async ({ page }) => {
  await open(page);
  await page.getByLabel("Size (contracts)", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Update the preview" }).click();
  await expect(
    page.getByRole("region", { name: "What changed since the last preview" }),
  ).toContainText("Your size: 10 → 8");
});

test("no urgency, no countdown, no live option", async ({ page }) => {
  await open(page);
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/hurry|act now|seconds left|limited time|live trading|trade live/i);
  expect(text).toMatch(/valid until \d\d:\d\d:\d\d UTC/);
  await expect(page.getByRole("option", { name: /live/i })).toHaveCount(0);
});

test("without a portfolio change from the server nothing about it is on the screen", async ({
  page,
}) => {
  await open(page);
  await expect(page.locator("[data-portfolio-change]")).toHaveCount(0);
  await expect(page.getByText(/portfolio change|portfolio optimizer/i)).toHaveCount(0);
});

test("with one: proposed, current and no action in a table, the ledger's parts, and the optimizer's line under the size", async ({
  page,
}) => {
  const api = await open(page, PREVIEW_WITH_CHANGE);
  const region = page.getByRole("region", { name: "Portfolio change", exact: true });
  await expect(region).toBeVisible();
  await expect(region.getByRole("columnheader")).toHaveText([
    "Figure",
    "Proposed",
    "Current",
    "No action",
  ]);
  await expect(
    region.getByRole("row", { name: /Loss if every game goes wrong/ }).getByRole("cell"),
  ).toHaveText(["$106.77", "$102.50", "$102.50"]);
  // a figure the server could not read is said, not shown as a number
  await expect(region.getByRole("row", { name: /Bad-week loss/ }).getByRole("cell")).toHaveText([
    "not available",
    "not available",
    "not available",
  ]);
  await expect(region).toContainText("Paper portfolio now: $9995.002501 in 2 accounts");
  await expect(region).toContainText("$9897.50");
  await expect(region).toContainText("$97.502501");
  await expect(region).toContainText("not part of the order you confirm");
  await expect(page.locator("section[data-section='size']")).toContainText(
    "Portfolio optimizer: no action.",
  );
  // the recorded sections and what is confirmed are the same as without it
  await expect(page.locator("section[data-section] h2")).toHaveText(
    PREVIEW.sections.map((s, k) => `${String(k + 1)}. ${s.title}`),
  );
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Confirm paper order" }).click();
  await expect(page.getByRole("status")).toContainText("Paper order placed");
  expect(api.sent.find((x) => x.path.endsWith("/confirm"))?.body).toEqual({
    ...PREVIEW.confirm,
    acknowledgePass: true,
  });
  // once ordered, what the trade would do is history: the section and its line are gone
  await expect(page.locator("[data-portfolio-change]")).toHaveCount(0);
  await expect(page.getByText(/portfolio optimizer/i)).toHaveCount(0);
});

test("the preview is shown first and its portfolio change is asked for by itself", async ({
  page,
}) => {
  const api = await open(
    page,
    { ...PREVIEW, portfolioChange: { status: "pending" } },
    PREVIEW_WITH_CHANGE.portfolioChange,
  );
  await expect(page.locator("[data-portfolio-change='available']")).toBeVisible();
  const asked = api.sent.filter((x) => x.path.endsWith("/portfolio-change"));
  expect(asked.at(-1)).toEqual({
    path: `/api/ops/preview/${PREVIEW.id}/portfolio-change`,
    body: null,
    auth: "Bearer ops-key-e2e",
  });
  await expect(page.locator("section[data-section='size']")).toContainText(
    "Portfolio optimizer: no action.",
  );
});

const whole = PREVIEW_WITH_CHANGE.portfolioChange as unknown as Record<string, unknown>;
const without = (k: string) => Object.fromEntries(Object.entries(whole).filter(([x]) => x !== k));
for (const [name, odd] of [
  ["an unknown status", { ...whole, status: "other" }],
  ["no responses", without("responses")],
  ["no time", without("asOf")],
  ["a time no date has", { ...whole, asOf: 1e300 }],
  [
    "a figure that is text",
    { ...whole, rows: [{ key: "k", label: "l", unit: "usd", proposed: "1" }] },
  ],
  ["nothing at all", null],
  ["a list", []],
] as const)
  for (const how of ["with the preview", "asked for by itself"] as const)
    test(`a portfolio change with ${name}, sent ${how}, never takes the preview away`, async ({
      page,
    }) => {
      await open(
        page,
        {
          ...PREVIEW,
          portfolioChange: (how === "with the preview" ? odd : { status: "pending" }) as never,
        },
        odd,
      );
      const region = page.getByRole("region", { name: "Portfolio change", exact: true });
      await expect(region).toContainText("Unavailable:");
      expect(await region.innerText()).not.toMatch(/\$\d/);
      await expect(page.locator("section[data-section]")).toHaveCount(PREVIEW.sections.length);
      await page.getByRole("checkbox").check();
      await page.getByRole("button", { name: "Confirm paper order" }).click();
      await expect(page.getByRole("status")).toContainText("Paper order placed");
    });

test("an unavailable portfolio change gives the reason and no figure", async ({ page }) => {
  await open(page, PREVIEW_CHANGE_UNAVAILABLE);
  const region = page.getByRole("region", { name: "Portfolio change", exact: true });
  await expect(region).toContainText(
    "Unavailable: the account's risk state is unknown: a mark is stale or missing",
  );
  await expect(region.getByRole("table")).toHaveCount(0);
  expect(await region.innerText()).not.toMatch(/\$\d/);
});

const TOKEN = "33193416609807348914020890528476357999280954853989523034311916330963230393562";
for (const [name, c] of [
  ["reason", { status: "unavailable", asOf: 1, optimizer: null, reason: `${TOKEN}:yes: closed` }],
  ["optimizer line", { ...whole, optimizer: `Portfolio optimizer: ${TOKEN}` }],
  ["note", { ...whole, notes: [TOKEN] }],
  ["trade-off", { ...whole, tradeoffs: [{ topic: "x", direction: "worse", text: TOKEN }] }],
  ["response", { ...whole, responses: [TOKEN] }],
] as const)
  test(`at 320 pixels a 77-digit id in the ${name} does not widen the page`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await open(page, { ...PREVIEW, portfolioChange: { status: "pending" } }, c);
    await expect(page.getByText(TOKEN).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  });

const routingPanel = (page: Page) => page.getByRole("region", { name: "Simulated routing" });
const confirmIt = async (page: Page) => {
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Confirm paper order" }).click();
  // the simulated routing below it has a status of its own
  await expect(page.getByRole("status").first()).toContainText("Paper order placed");
};

test("without an offer from the server, nothing about simulated routing is shown or asked for", async ({
  page,
}) => {
  const api = await open(page);
  await confirmIt(page);
  await expect(page.getByText(/simulat/i)).toHaveCount(0);
  expect(api.sent.some((x) => x.path.endsWith("/routing"))).toBe(false);
});

test("simulated routing: only after confirming, on request, and every figure says Simulation", async ({
  page,
}) => {
  const api = await open(page, PREVIEW, null, {});
  await expect(routingPanel(page)).toHaveCount(0);
  await confirmIt(page);
  await expect(routingPanel(page)).toContainText("your paper portfolio does not change");
  await expect(routingPanel(page).locator("[data-sim-row]")).toHaveCount(0);
  const button = routingPanel(page).getByRole("button", { name: "Run simulated routing" });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(routingPanel(page)).toContainText(
    "Simulation: partly filled. Reason: the recorded book did not hold the whole size within the limit.",
  );
  // what happened is announced, and the focus is on it: the button is gone
  const said = routingPanel(page).getByRole("status");
  await expect(said).toContainText("Simulation: partly filled");
  await expect(said).toBeFocused();
  const rows = await routingPanel(page).locator("[data-sim-row]").allInnerTexts();
  expect(rows).toHaveLength(9);
  for (const r of rows) expect(r).toMatch(/^Simulation: /);
  await expect(routingPanel(page)).toContainText("there was one venue to route to");
  // one run a preview: once it is there, there is nothing more to press
  await expect(button).toHaveCount(0);
  const asked = api.sent.filter((x) => x.path.endsWith("/routing"));
  // the page may read the stored run more than once (React's development mode); it asks for one run
  expect(asked.filter((x) => x.body !== null).map((x) => x.body)).toEqual([{}]);
  expect(new Set(asked.map((x) => x.auth))).toEqual(new Set(["Bearer ops-key-e2e"]));
  // an edited preview is another one, not confirmed: the panel goes
  await page.getByRole("button", { name: "Update the preview" }).click();
  await expect(routingPanel(page)).toHaveCount(0);
});

test("a stored simulated run is shown without running one, and a refusal gives its reason and no figure", async ({
  page,
}) => {
  const api = await open(page, PREVIEW, null, { stored: ROUTING_RUN });
  await confirmIt(page);
  await expect(routingPanel(page)).toContainText("Simulation: Contracts filled");
  expect(api.sent.some((x) => x.path.endsWith("/routing") && x.body !== null)).toBe(false);
  await page.unrouteAll();
  await open(page, PREVIEW, null, { refuses: "the market intelligence switch is off" });
  await confirmIt(page);
  await routingPanel(page).getByRole("button", { name: "Run simulated routing" }).click();
  await expect(routingPanel(page).getByRole("alert")).toHaveText(
    "Unavailable: the market intelligence switch is off",
  );
  await expect(routingPanel(page).locator("[data-sim-row]")).toHaveCount(0);
  await expect(
    routingPanel(page).getByRole("button", { name: "Run simulated routing" }),
  ).toBeFocused();
});

test("an answer that is not a run gives a plain error and leaves the page as it was", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(e.message));
  const answers: unknown[] = [
    {},
    { run: "x" },
    { run: {} },
    { run: { ...ROUTING_RUN, fills: undefined } },
    { run: { ...ROUTING_RUN, notes: undefined } },
    { run: { ...ROUTING_RUN, book: undefined } },
    { run: { ...ROUTING_RUN, at: "x" } },
    { run: { ...ROUTING_RUN, status: "zzz" } },
  ];
  await open(page, PREVIEW, null, {});
  let body: unknown = {};
  await page.route("**/api/ops/preview/*/routing", (r) =>
    r.fulfill({ json: r.request().method() === "GET" ? { run: null } : body }),
  );
  await confirmIt(page);
  const button = routingPanel(page).getByRole("button", { name: "Run simulated routing" });
  for (body of answers) {
    await button.click();
    await expect(routingPanel(page).getByRole("alert")).toHaveText(
      "Unavailable: the server's answer about the simulated run could not be read",
    );
    await expect(button).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm paper order" })).toBeVisible();
  }
  expect(failures).toEqual([]);
});

test("a long reason without a space wraps on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, PREVIEW, null, {
    stored: { ...ROUTING_RUN, status: "not_routed", reason: `limit (${"7".repeat(77)})` },
  });
  await confirmIt(page);
  await expect(routingPanel(page)).toContainText("7777");
  expect(await routingPanel(page).evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
