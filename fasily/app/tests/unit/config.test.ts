import { describe, it, expect, afterEach } from "vitest";
import { config, resetConfigForTests } from "@/server/config";

describe("config", () => {
  const saved = process.env.APP_ENV;
  afterEach(() => {
    process.env.APP_ENV = saved;
    resetConfigForTests();
  });

  it("refuses to start without an explicit APP_ENV, so production never falls back to showing codes", () => {
    delete process.env.APP_ENV;
    resetConfigForTests();
    expect(() => config()).toThrow();
  });
});
