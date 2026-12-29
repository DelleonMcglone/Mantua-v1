import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * SEC-014 — the desktop browser suite against the PRODUCTION build served
 * with the enforced Content-Security-Policy from vercel.json
 * (e2e/csp/vite.csp.config.ts). A spec that the policy breaks fails, and
 * the teardown fails the run on any reported violation at all.
 *
 * The auth SDK is shimmed here as in the main suite, so Privy's own frames
 * and connections are not exercised; their hosts follow Privy's published
 * CSP guidance (server/src/lib/security/csp.ts).
 */
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const violations = path.resolve(import.meta.dirname, "test-results/csp-violations.log");
mkdirSync(path.dirname(violations), { recursive: true });
// Every worker loads this file too, one more after each failed test. Only the
// run itself starts the log afresh, or what was reported so far is lost.
if (process.env.TEST_WORKER_INDEX === undefined) writeFileSync(violations, "");
process.env.CSP_VIOLATIONS_FILE = violations;

export default defineConfig({
  testDir: "./e2e",
  testIgnore: /e2e[\\/]mobile[\\/]/,
  globalTeardown: "./e2e/csp/teardown.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  timeout: 45_000,
  use: {
    baseURL: "http://localhost:4175",
    trace: "retain-on-failure",
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command:
      "npx vite build --config e2e/csp/vite.csp.config.ts && npx vite preview --config e2e/csp/vite.csp.config.ts --port 4175 --strictPort",
    url: "http://localhost:4175",
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      VITE_E2E_AUTH: "shim",
      VITE_PRIVY_APP_ID: "e2e-shim",
      VITE_API_BASE_URL: "",
      VITE_ARC_RPC_URL: "http://localhost:4175/__e2e/rpc",
      VITE_GASLESS_ENABLED: "",
      CSP_VIOLATIONS_FILE: violations,
    },
  },
});
