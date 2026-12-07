import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./harness.ts";

/**
 * The private-beta front door (owner, 2026-11-26): the brand hero and copy,
 * a "Private Beta" label, an access code and the demo video under it — no
 * waitlist, no login. The code is checked by `/api/beta-access` (mocked here as the
 * server answers it); a correct entry is remembered, so a reload goes
 * straight to the app, and from there login is the usual one.
 */
const CODE = "100326";

/** The server's side of the code check: a cookie the status read honours. */
async function mockAccessServer(page: Page) {
  const tries: unknown[] = [];
  let granted = false;
  await page.route("**/api/beta-access", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { code?: string };
      tries.push(body);
      if (body.code === CODE) {
        granted = true;
        await route.fulfill({ json: { ok: true } });
      } else {
        await route.fulfill({
          status: 401,
          json: { error: "That code didn't work.", code: "WRONG_CODE" },
        });
      }
      return;
    }
    await route.fulfill({ json: { granted } });
  });
  return { tries };
}

test("the landing page shows the beta copy and the access code, with no waitlist or login", async ({
  page,
}) => {
  await mockApi(page, { noBetaAccess: true });
  await page.goto("/");

  await expect(page.getByTestId("landing-page")).toBeVisible();
  await expect(page.locator('img[src="/assets/waitlist-hero.png"]')).toBeVisible();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Trade sports prediction markets with AI agents.",
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Research markets, size positions, and execute autonomously. You set the strategy. Your agent executes it.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Private Beta" })).toBeVisible();
  await expect(page.getByLabel("Access code")).toBeVisible();
  await expect(page.getByRole("button", { name: "Enter" })).toBeDisabled();

  await expect(page.getByText(/waitlist/i)).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);
  const header = page.locator("header");
  await expect(
    header.getByRole("button", { name: /log in|sign up|help|toggle theme|menu/i }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Terms of Use" })).toBeVisible();
});

test("the demo video sits directly under the access code, shows its poster and does not autoplay", async ({
  page,
}) => {
  await mockApi(page, { noBetaAccess: true });
  await page.goto("/");

  const video = page.getByTestId("demo-video").locator("video");
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute("src", "/media/mantua-demo.mp4");
  await expect(video).toHaveAttribute("poster", "/media/mantua-demo-poster.jpg");
  await expect(video).toHaveAttribute("preload", "metadata");
  await expect(video).toHaveAttribute("controls", "");
  await expect(video).not.toHaveAttribute("autoplay");
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);

  // Directly under the form: nothing but the form sits between them.
  const form = await page.getByTestId("access-form").boundingBox();
  const box = await video.boundingBox();
  expect(form && box && box.y >= form.y + form.height).toBe(true);
  expect(form && box && box.y - (form.y + form.height) < 80).toBe(true);

  // Fits a phone with no sideways scroll.
  await page.setViewportSize({ width: 375, height: 812 });
  const fits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(fits).toBe(true);
  const narrow = await video.boundingBox();
  expect(narrow && narrow.width <= 375).toBe(true);
});

test("a wrong code shows a short error and keeps the visitor out", async ({ page }) => {
  await mockApi(page, { noBetaAccess: true });
  const { tries } = await mockAccessServer(page);
  await page.goto("/");

  await page.getByLabel("Access code").fill("123456");
  await page.getByRole("button", { name: "Enter" }).click();
  await expect(page.getByRole("alert")).toHaveText("That code didn't work.");
  await expect(page.getByTestId("landing-page")).toBeVisible();
  await expect(page.getByLabel("Access code")).toHaveValue("");
  expect(tries).toEqual([{ code: "123456" }]);
});

test("the right code opens home, login is the usual one, and a reload keeps access", async ({
  page,
}) => {
  await mockApi(page, { noBetaAccess: true });
  const { tries } = await mockAccessServer(page);
  await page.goto("/");

  await page.getByLabel("Access code").fill(CODE);
  await page.getByRole("button", { name: "Enter" }).click();
  await expect(page.getByTestId("landing-page")).toHaveCount(0);
  await expect(page.locator("main")).toBeVisible();
  await expect(page.getByRole("button", { name: /log in/i }).first()).toBeVisible();
  expect(tries).toEqual([{ code: CODE }]);

  await page.reload();
  await expect(page.getByRole("button", { name: /log in/i }).first()).toBeVisible();
  await expect(page.getByTestId("landing-page")).toHaveCount(0);
});

test("/login asks for the code first, then opens the usual login", async ({ page }) => {
  await mockApi(page, { noBetaAccess: true });
  await mockAccessServer(page);
  await page.goto("/login");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("Access code").fill(CODE);
  await page.getByRole("button", { name: "Enter" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("direct links into the app are held behind the code too", async ({ page }) => {
  await mockApi(page, { noBetaAccess: true });
  for (const url of ["/?open=discover", "/?open=profile", "/waitlist", "/login"]) {
    await page.goto(url);
    await expect(page.getByTestId("landing-page"), url).toBeVisible();
    await expect(page.getByRole("dialog"), url).toHaveCount(0);
  }
});

test("a remembered entry the server no longer honours closes the gate again", async ({ page }) => {
  await mockApi(page, { noBetaAccess: true });
  await page.addInitScript(() => {
    localStorage.setItem("mantua:beta-access", "1");
  });
  await page.goto("/");
  await expect(page.getByTestId("landing-page")).toBeVisible();
});

test("the public legal pages stay open without the code", async ({ page }) => {
  await mockApi(page, { noBetaAccess: true });
  await page.goto("/");
  await page.getByRole("button", { name: "Terms of Use" }).first().click();
  await expect(page.getByRole("heading", { name: "Terms of Use" })).toBeVisible();
});
