import { defineConfig } from "@playwright/test";

/**
 * The three apps, built for the web, against a real FASILY server on the throwaway fasily_e2e database.
 * Run from fasily/mobile with: npm run e2e -- --trace off
 */
export const E2E_DB = "postgres://fasily@localhost:5433/fasily_e2e";
export const API = "http://localhost:3100";
export const APPS = { customer: 8091, partner: 8092, mufassal: 8093 } as const;

const app = (name: keyof typeof APPS) => ({
  command: `EXPO_OFFLINE=1 EXPO_PUBLIC_API_URL=${API} EXPO_PUBLIC_APP_ENV=development npx expo export --platform web --output-dir dist-e2e && node ../../e2e/serve.mjs dist-e2e ${APPS[name]}`,
  cwd: `../apps/${name}`,
  url: `http://localhost:${APPS[name]}`,
  timeout: 400_000,
  reuseExistingServer: false,
});

export default defineConfig({
  testDir: ".",
  timeout: 180_000,
  workers: 1,
  fullyParallel: false,
  globalSetup: "./global-setup.ts",
  use: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: process.env.SHOTS ? 2 : 1,
    locale: "ar-SA",
    launchOptions: { executablePath: process.env.PW_CHROMIUM ?? "/opt/pw-browsers/chromium" },
  },
  webServer: [
    {
      command: "npx next dev -p 3100",
      cwd: "../../app",
      url: `${API}/owner/login`,
      timeout: 180_000,
      reuseExistingServer: false,
      env: {
        APP_ENV: "development",
        DATABASE_URL: E2E_DB,
        STORAGE_DIR: "./.storage-e2e",
        SESSION_SECRET: "e2e-secret",
        APP_ORIGINS: Object.values(APPS).map((p) => `http://localhost:${p}`).join(","),
      },
    },
    app("customer"),
    app("partner"),
    app("mufassal"),
  ],
});
