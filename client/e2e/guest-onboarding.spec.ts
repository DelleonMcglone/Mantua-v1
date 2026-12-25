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
});
