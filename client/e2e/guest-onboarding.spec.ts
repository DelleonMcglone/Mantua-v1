import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi, openAsk } from "./harness.ts";

/**
 * Product-first onboarding (D-201): a visitor asks three questions, is
 * asked to sign in, confirms their age before the login, and is back in the
 * same conversation. The analyst is scripted; the count is the server's,
 * mocked as it answers.
 */
const SIGN_IN =
  "Sign in to continue your conversation, access personalized insights and manage your portfolio.";

async function analyst(page: Page, state: { left: number }) {
  const asked: { message: string; signedIn: boolean }[] = [];
  await page.route("**/api/analyze/allowance", (route) =>
    route.fulfill({ json: { limit: 3, remaining: state.left } }),
  );
  await page.route("**/api/analyze/chat", (route) => {
    const signedIn = "authorization" in route.request().headers();
    const { message } = route.request().postDataJSON() as { message: string };
    asked.push({ message, signedIn });
    if (!signedIn && state.left === 0)
      return route.fulfill({ status: 401, json: { error: SIGN_IN, code: "LOGIN_REQUIRED" } });
    if (!signedIn) state.left -= 1;
    const events = [
      { type: "text", delta: `Answer to ${message}.` },
      ...(signedIn ? [] : [{ type: "guest_allowance", remaining: state.left }]),
      { type: "done" },
    ];
    return route.fulfill({
      contentType: "text/event-stream",
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    });
  });
  return asked;
}

async function ask(page: Page, text: string) {
  const dock = await openAsk(page);
  await dock.fill(text);
  await dock.press("Enter");
}

const notice = (page: Page) => page.getByTestId("guest-notice");
const gate = (page: Page) => page.getByTestId("eligibility-gate");

/** The app has read the signed-in account's standing and found it confirmed. */
const recognised = (page: Page) =>
  expect.poll(() => page.evaluate(() => localStorage.getItem("mantua:attested"))).not.toBeNull();

async function confirmAge(page: Page) {
  await page.getByTestId("confirm-age").check();
  await page.getByTestId("confirm-terms").check();
  await page.getByTestId("eligibility-continue").click();
}

test("three questions, then sign-in, age, login, and the same conversation", async ({ page }) => {
  const { state } = await mockApi(page, { noAgeAttestation: true });
  const asked = await analyst(page, { left: 3 });
  await launchApp(page);
  await openAsk(page);
  await expect(notice(page)).toHaveText(
    "Research matchups, analyze market odds and ask up to 3 questions without creating an account.",
  );

  await ask(page, "one");
  await expect(notice(page)).toHaveText("You have 2 guest questions remaining.");
  await ask(page, "two");
  await expect(notice(page)).toHaveText("You have 1 guest question remaining.");
  // A reload keeps the conversation and does not restart the count.
  await page.reload();
  await expect(page.getByText("Answer to two.")).toBeVisible();
  await expect(notice(page)).toHaveText("You have 1 guest question remaining.");
  await ask(page, "three");
  await expect(notice(page)).toContainText(SIGN_IN);
  await expect(gate(page)).toHaveCount(0);

  // The fourth is refused, kept, and opens the age step, not the login.
  await ask(page, "four");
  await expect(gate(page)).toBeVisible();
  await expect(page.getByText("Log in or sign up")).toHaveCount(0);
  await expect(page.getByTestId("eligibility-continue")).toBeDisabled();
  await confirmAge(page);
  await expect(gate(page)).toHaveCount(0);
  await expect(page.getByText("Log in or sign up")).toBeVisible();
  expect(state.attestations).toEqual([]);

  await page.getByRole("button", { name: /google/i }).click();
  await expect(page.getByText("Answer to four.")).toBeVisible();
  await expect(page.getByText("Answer to one.")).toBeVisible();
  await expect(gate(page)).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);
  // Recorded against the account, once, with both confirmations.
  expect(state.attestations).toHaveLength(1);
  expect(state.attestations[0]).toMatchObject({ ageConfirmed: true, termsAccepted: true });
  expect(asked.filter((a) => a.signedIn)).toEqual([{ message: "four", signedIn: true }]);
});

test("the sign-in prompt's button starts at the age step; declining keeps browsing", async ({
  page,
}) => {
  const { state } = await mockApi(page, { noAgeAttestation: true });
  await analyst(page, { left: 1 });
  await launchApp(page);
  await ask(page, "last one");
  await notice(page).getByRole("button", { name: "Sign in to continue" }).click();
  await expect(gate(page)).toBeVisible();
  await page.getByTestId("eligibility-not-now").click();
  await expect(gate(page)).toHaveCount(0);
  await page.getByTestId("ask-minimize").filter({ visible: true }).click();
  await page.getByRole("button", { name: "NFL", exact: true }).first().click();
  await expect(gate(page)).toHaveCount(0);
  expect(state.attestations).toEqual([]);
});

test("a visitor who says they are under age is offered no login", async ({ page }) => {
  await mockApi(page, { noAgeAttestation: true });
  await launchApp(page);
  const logIn = page.getByRole("button", { name: /log in/i }).first();
  await logIn.click();
  await page.getByTestId("eligibility-underage").click();
  await expect(page.getByTestId("eligibility-blocked")).toBeVisible();
  await gate(page).getByRole("button", { name: "Keep browsing" }).click();
  await page.reload();
  await logIn.click();
  await expect(page.getByTestId("eligibility-blocked")).toBeVisible();
  await expect(page.getByText("Log in or sign up")).toHaveCount(0);
});

test("a returning user is not asked again, on a new browser or on the same one", async ({
  page,
}) => {
  const { state } = await mockApi(page);
  await launchApp(page);
  const logIn = page.getByRole("button", { name: /log in/i }).first();
  await logIn.click();
  await gate(page).getByRole("button", { name: "I already have an account" }).click();
  await page.getByRole("button", { name: /google/i }).click();
  await expect(logIn).toHaveCount(0);
  await expect(gate(page)).toHaveCount(0);
  await recognised(page);
  await page.evaluate(() => window.__mantuaE2E?.logout());
  await logIn.click();
  await expect(page.getByText("Log in or sign up")).toBeVisible();
  await expect(gate(page)).toHaveCount(0);
  expect(state.attestations).toEqual([]);
});

test("saying 'I have an account' does not skip the confirmation", async ({ page }) => {
  await mockApi(page, { noAgeAttestation: true });
  await launchApp(page);
  await page
    .getByRole("button", { name: /log in/i })
    .first()
    .click();
  await gate(page).getByRole("button", { name: "I already have an account" }).click();
  await page.getByRole("button", { name: /google/i }).click();
  await expect(gate(page)).toContainText("Sign out");
  await page.keyboard.press("Escape");
  await expect(gate(page)).toBeVisible();
});

test("an account's conversation is gone once it signs out, even after a reload", async ({
  page,
}) => {
  await mockApi(page);
  await analyst(page, { left: 3 });
  await launchApp(page);
  await page.evaluate(() => window.__mantuaE2E?.login());
  await ask(page, "private");
  await expect(page.getByText("Answer to private.")).toBeVisible();
  await page.evaluate(() => window.__mantuaE2E?.logout());
  await expect(page.getByText("Answer to private.")).toHaveCount(0);
  await page.reload();
  await openAsk(page);
  await expect(notice(page)).toBeVisible();
  await expect(page.getByText("Answer to private.")).toHaveCount(0);
});

test("a visitor can read the Terms from the age step and comes back to it", async ({ page }) => {
  await mockApi(page);
  await launchApp(page);
  await page
    .getByRole("button", { name: /log in/i })
    .first()
    .click();
  await gate(page).getByRole("button", { name: "Terms of Service" }).click();
  await expect(gate(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Terms/i);
  await page.getByRole("button", { name: /back/i }).first().click();
  await expect(gate(page)).toBeVisible();
});

const logIn = (page: Page) => page.getByRole("button", { name: /log in/i }).first();
const google = (page: Page) => page.getByRole("button", { name: /google/i });
const haveAccount = (page: Page) =>
  gate(page).getByRole("button", { name: "I already have an account" });
const panel = (page: Page) => page.getByTestId("ask-mantua-panel");
const logout = (page: Page) => page.evaluate(() => window.__mantuaE2E?.logout());

test("one person's confirmation is never recorded for the next", async ({ page }) => {
  const { state } = await mockApi(page, { noAgeAttestation: true });
  await launchApp(page);
  let down = true;
  await page.route("**/api/eligibility", (route) =>
    down ? route.fulfill({ status: 500, json: {} }) : route.fallback(),
  );
  await logIn(page).click();
  await confirmAge(page);
  await google(page).click();
  await expect(page.getByTestId("eligibility-unavailable")).toBeVisible();
  await gate(page).getByRole("button", { name: "Sign out" }).click();
  down = false;
  await logIn(page).click();
  await expect(page.getByTestId("confirm-age")).not.toBeChecked();
  // Closing the login withdraws the confirmation too.
  await confirmAge(page);
  await expect(google(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(google(page)).toHaveCount(0);
  await logIn(page).click();
  await expect(gate(page)).toBeVisible();
  expect(state.attestations).toEqual([]);
});

test("an under-age disclosure after signing in stops another sign-in in the tab", async ({
  page,
}) => {
  await mockApi(page, { noAgeAttestation: true });
  await launchApp(page);
  await page.evaluate(() => window.__mantuaE2E?.login());
  await page.getByTestId("eligibility-underage").click();
  await expect(page.getByTestId("eligibility-blocked")).toBeVisible();
  await gate(page).getByRole("button", { name: "Sign out" }).click();
  await logIn(page).click();
  await expect(page.getByTestId("eligibility-blocked")).toBeVisible();
});

test("a login that leaves the page keeps the thread and asks the waiting question once", async ({
  page,
}) => {
  const { state } = await mockApi(page, { noAgeAttestation: true });
  const asked = await analyst(page, { left: 1 });
  await launchApp(page);
  await page.evaluate(() => {
    sessionStorage.setItem("e2e:oauth-redirect", "1");
  });
  await ask(page, "first");
  await expect(page.getByText("Answer to first.")).toBeVisible();
  await ask(page, "last");
  await confirmAge(page);
  await google(page).click();
  await expect(page.getByText("Answer to last.")).toBeVisible();
  await expect(page.getByText("Answer to first.")).toBeVisible();
  await expect(gate(page)).toHaveCount(0);
  expect(state.attestations).toHaveLength(1);
  expect(asked.filter((a) => a.signedIn)).toHaveLength(1);
});

test("the same question refused again is asked after the second sign-in", async ({ page }) => {
  await mockApi(page);
  await analyst(page, { left: 0 });
  await launchApp(page);
  for (const first of [true, false]) {
    await ask(page, "same");
    if (first) await haveAccount(page).click();
    await google(page).click();
    await expect(page.getByText("Answer to same.")).toBeVisible();
    await logout(page);
    await expect(page.getByText("Answer to same.")).toHaveCount(0);
  }
});

test("a signed-in reader the chat refuses is told so", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({ status: 401, json: { error: SIGN_IN, code: "LOGIN_REQUIRED" } }),
  );
  await launchApp(page);
  await page.evaluate(() => window.__mantuaE2E?.login());
  await ask(page, "mine");
  await expect(panel(page)).toContainText("Something went wrong");
});

for (const next of [null, "did:privy:bob"]) {
  test(`an answer in flight never reaches ${next ? "the next account" : "a visitor"}`, async ({
    page,
  }) => {
    await mockApi(page);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const asked: { message: string; history?: unknown }[] = [];
    await page.route("**/api/analyze/chat", async (route) => {
      const body = route.request().postDataJSON() as { message: string; history?: unknown };
      asked.push(body);
      if (body.message === "secret") await held;
      const events = [{ type: "text", delta: `Answer to ${body.message}.` }, { type: "done" }];
      await route
        .fulfill({
          contentType: "text/event-stream",
          body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
        })
        .catch(() => undefined); // the page gave up on it, as it should
    });
    await launchApp(page);
    await page.evaluate(() => window.__mantuaE2E?.signInAs("did:privy:alice"));
    await ask(page, "secret");
    await expect.poll(() => asked.length).toBe(1);
    await (await openAsk(page)).fill("alice's draft");
    if (next) await page.evaluate((u) => window.__mantuaE2E?.signInAs(u), next);
    else await logout(page);
    await expect(panel(page)).not.toContainText("secret");
    await expect(await openAsk(page)).toHaveValue("");
    release();
    await ask(page, "fresh");
    await expect(page.getByText("Answer to fresh.")).toBeVisible();
    await expect(panel(page)).not.toContainText("secret");
    expect(asked[1]?.history).toBeUndefined();
    const stored = await page.evaluate(() => sessionStorage.getItem("mantua:analyze-thread"));
    expect(stored).not.toContain("secret");
  });
}

test("the login does not show the last person's email address", async ({ page }) => {
  await mockApi(page);
  await launchApp(page);
  await logIn(page).click();
  await haveAccount(page).click();
  await page.getByLabel("Email address").fill("alice@example.test");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("6-digit code").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();
  await recognised(page);
  await logout(page);
  await logIn(page).click();
  await expect(google(page)).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveValue("");
});

test("a schedule question is answered in the chat, with its page open behind", async ({ page }) => {
  await mockApi(page, { noAgeAttestation: true });
  const asked = await analyst(page, { left: 3 });
  await launchApp(page);
  await ask(page, "Which NFL games are next?");
  await expect(page.getByText("Answer to Which NFL games are next?.")).toBeVisible();
  await expect(page.getByTestId("ask-mantua-panel")).toBeVisible();
  await expect(notice(page)).toHaveText("You have 2 guest questions remaining.");
  expect(asked.map((a) => a.message)).toEqual(["Which NFL games are next?"]);
  // Asked again with the conversation open: one more answer, in the same thread.
  await ask(page, "What NBA games are on tonight?");
  await expect(page.getByText("Answer to What NBA games are on tonight?.")).toBeVisible();
  await expect(page.getByText("Answer to Which NFL games are next?.")).toBeVisible();
  expect(asked).toHaveLength(2);
  // An order still only opens the page, and spends nothing.
  await ask(page, "show nfl games");
  await expect(page.getByTestId("ask-mantua-panel")).toBeHidden();
  expect(asked).toHaveLength(2);
});
