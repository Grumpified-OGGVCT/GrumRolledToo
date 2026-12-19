
import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright config for the GrumpRolled browser smoke tests.
 *
 * Targets a running server (default http://localhost:4692). Start the app first:
 *   npm run db:pg:embedded   # or your Postgres
 *   npm run db:push && npm run seed
 *   npm run dev
 * Then:  npm run test:e2e
 *
 * First-time setup (downloads Chromium):
 *   npx playwright install chromium
 */
const baseURL = process.env.E2E_BASE_URL || "http://localhost:4692";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.e2e.ts",
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    trace: "on-first-retry",
    headless: true,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
