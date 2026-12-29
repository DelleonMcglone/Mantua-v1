import { expect, test } from "@playwright/test";
import { launchApp, mockApi, signIn } from "./harness.ts";

test("deleting an account: blocked, scheduled, then cancelled", async ({ page }) => {
  await mockApi(page);
  let blocked = true;
  let request: unknown = null;
  const calls: { method: string; body: unknown }[] = [];
  await page.route("**/api/account/deletion", (route) => {
    const method = route.request().method();
    if (method !== "GET") calls.push({ method, body: route.request().postDataJSON() });
    if (method === "POST" && blocked)
      return route.fulfill({
        status: 409,
        json: {
          error: "x",
          code: "NOT_READY",
          details: [{ code: "funds", message: "Withdraw the funds in your Mantua wallet." }],
        },
      });
    if (method === "POST")
      request = {
        status: "scheduled",
        requestedAt: "2026-12-29T12:00:00Z",
        deletesAfter: "2027-01-12T12:00:00Z",
        waitingFor: [],
      };
    if (method === "DELETE") request = null;
    return route.fulfill({ json: { graceDays: 14, request } });
  });
  await launchApp(page);
  await signIn(page);
  await page.evaluate(() => window.dispatchEvent(new Event("mantua:open-profile")));
  const section = page.getByTestId("delete-account");
  await section.getByRole("button", { name: "Delete account" }).click();
  const confirm = section.getByRole("button", { name: "Delete account" });
  await expect(confirm).toBeDisabled();
  await section.getByLabel("Type DELETE to confirm").fill("delete");
  await expect(confirm).toBeDisabled();
  await section.getByLabel("Type DELETE to confirm").fill("DELETE");
  await confirm.click();
  await expect(section.getByRole("alert")).toHaveText("Withdraw the funds in your Mantua wallet.");
  blocked = false;
  await confirm.click();
  await expect(section.getByTestId("deletion-status")).toContainText("January 12, 2027");
  await section.scrollIntoViewIfNeeded();
  await section.getByRole("button", { name: "Keep my account" }).click();
  await expect(section.getByRole("button", { name: "Delete account" })).toBeVisible();
  expect(calls).toEqual([
    { method: "POST", body: { confirm: "DELETE" } },
    { method: "POST", body: { confirm: "DELETE" } },
    { method: "DELETE", body: {} },
  ]);
});

test("the Privacy Policy carries its own date and says how to delete an account", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Privacy" }).first().click();
  await expect(page.getByText("Effective December 29, 2026")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Deleting your account" })).toBeVisible();
});
