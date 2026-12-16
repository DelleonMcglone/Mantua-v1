import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { CANARY_HOST } from "./canary-host.ts";

/**
 * SEC-014 — proves the CSP suite can see a violation at all: a connection
 * to a host outside `connect-src` must be refused by the browser and
 * reported to the collector. The teardown requires this one report and
 * ignores it; any other report fails the run.
 */
test("the enforced policy refuses an unlisted connection and reports it", async ({ page }) => {
  await page.goto("/");
  const refused = await page.evaluate(async (host) => {
    const seen = new Promise<string>((resolve) => {
      document.addEventListener("securitypolicyviolation", (e) => {
        resolve(e.effectiveDirective);
      });
    });
    await fetch(`https://${host}/probe`).catch(() => undefined);
    return seen;
  }, CANARY_HOST);
  expect(refused).toBe("connect-src");
  // The report travels on its own: wait until the collector has it.
  const file = process.env.CSP_VIOLATIONS_FILE ?? "";
  await expect.poll(() => readFileSync(file, "utf8").includes(CANARY_HOST)).toBe(true);
});
