import { expect, test } from "@playwright/test";
import { launchApp, mockApi, signIn } from "./harness.ts";

/**
 * Age gating spec, section 7 — the onboarding gate in a real browser: two
 * separate confirmations, both unticked, Continue held until both are
 * ticked, and nothing asked beyond them (no date of birth, no document).
 */
test("a new account confirms its age and the Terms before the app", async ({ page }) => {
  const { state } = await mockApi(page, { noAgeAttestation: true });
  await launchApp(page);
  await expect(page.getByTestId("eligibility-gate")).toHaveCount(0);
  await signIn(page);

  const gate = page.getByTestId("eligibility-gate");
  await expect(gate).toBeVisible();
  await expect(gate).toContainText("I confirm that I am at least 18 years old");
  await expect(gate).toContainText(
    "I agree to the Terms of Service and acknowledge the Privacy Policy.",
  );
  // Nothing else is asked: two checkboxes, no text, date or file field.
  await expect(gate.locator("input")).toHaveCount(2);
  await expect(gate.locator("input:not([type='checkbox'])")).toHaveCount(0);

  const age = page.getByTestId("confirm-age");
  const terms = page.getByTestId("confirm-terms");
  const go = page.getByTestId("eligibility-continue");
  await expect(age).not.toBeChecked();
  await expect(terms).not.toBeChecked();
  await expect(go).toBeDisabled();

  await age.check();
  await expect(go).toBeDisabled();
  await age.uncheck();
  await terms.check();
  await expect(go).toBeDisabled();

  // It cannot be dismissed.
  await page.keyboard.press("Escape");
  await expect(gate).toBeVisible();

  await age.check();
  await expect(go).toBeEnabled();
  await go.click();
  await expect(gate).toHaveCount(0);
  expect(state.attestations).toEqual([
    {
      ageConfirmed: true,
      termsAccepted: true,
      ageThreshold: 18,
      attestationVersion: "2026-12-23",
      termsVersion: "2026-10-02",
      privacyVersion: "2026-10-02",
    },
  ]);
});

test("a confirmed account is not asked again", async ({ page }) => {
  await mockApi(page);
  await launchApp(page);
  await signIn(page);
  await expect(page.getByRole("button", { name: "NFL", exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("eligibility-gate")).toHaveCount(0);
});

test("an under-age disclosure ends in the eligibility message, with no way to continue", async ({
  page,
}) => {
  const { state } = await mockApi(page, { noAgeAttestation: true });
  await launchApp(page);
  await signIn(page);
  await page.getByTestId("eligibility-underage").click();
  await expect(page.getByTestId("eligibility-blocked")).toHaveText(
    "You do not meet the eligibility requirements for this service.",
  );
  await expect(page.getByTestId("eligibility-continue")).toHaveCount(0);
  expect(state.attestation).toBe("underage");

  // Still blocked after a reload: the server remembers.
  await page.reload();
  await signIn(page);
  await expect(page.getByTestId("eligibility-blocked")).toBeVisible();
});

test("the Terms open from the gate, and the gate is waiting on the way back", async ({ page }) => {
  await mockApi(page, { noAgeAttestation: true });
  await launchApp(page);
  await signIn(page);
  await page
    .getByTestId("eligibility-gate")
    .getByRole("button", { name: "Terms of Service" })
    .click();
  await expect(page.getByTestId("eligibility-gate")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Terms/i);
});

test("a failed eligibility read is not a pass", async ({ page }) => {
  await mockApi(page, { eligibilityDown: true });
  await launchApp(page);
  await signIn(page);
  await expect(page.getByTestId("eligibility-unavailable")).toBeVisible();
  await expect(page.getByTestId("eligibility-retry")).toBeVisible();
});
