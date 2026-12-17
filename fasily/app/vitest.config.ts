import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    env: {
      APP_ENV: "test",
      DATABASE_URL: "postgres://fasily@localhost:5433/fasily_test",
      STORAGE_DIR: "./.storage-test",
      SESSION_SECRET: "test-secret",
    },
    globalSetup: ["tests/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 20000,
  },
});
