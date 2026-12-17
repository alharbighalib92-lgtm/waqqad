import { defineConfig } from "@playwright/test";

/**
 * End-to-end journeys against a real server on a throwaway database (fasily_e2e).
 * Run with: npm run e2e -- --trace off
 */
export const E2E_DB = "postgres://fasily@localhost:5433/fasily_e2e";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  workers: 1,
  fullyParallel: false,
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: "http://localhost:3100",
    locale: "ar-SA",
    launchOptions: { executablePath: process.env.PW_CHROMIUM ?? "/opt/pw-browsers/chromium" },
  },
  webServer: {
    command: "npx next dev -p 3100",
    url: "http://localhost:3100/owner/login",
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      APP_ENV: "development",
      DATABASE_URL: E2E_DB,
      STORAGE_DIR: "./.storage-e2e",
      SESSION_SECRET: "e2e-secret",
    },
  },
});
