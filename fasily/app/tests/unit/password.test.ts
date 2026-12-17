import { describe, it, expect } from "vitest";
import { hashPassword, isStrongPassword, verifyPassword } from "@/server/password";

describe("passwords typed on an Arabic keyboard", () => {
  it("counts Arabic-Indic digits as digits", () => {
    expect(isStrongPassword("Tailor٢٠٢٦")).toBe(true);
  });

  it("matches the same password whichever digits were typed", async () => {
    expect(await verifyPassword("Tailor2026", await hashPassword("Tailor٢٠٢٦"))).toBe(true);
    expect(await verifyPassword("Tailor٢٠٢٦", await hashPassword("Tailor2026"))).toBe(true);
    expect(await verifyPassword("Tailor2027", await hashPassword("Tailor٢٠٢٦"))).toBe(false);
  });
});
