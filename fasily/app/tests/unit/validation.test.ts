import { describe, it, expect } from "vitest";
import { isValidIban, isValidCr, isValidNationalId, isNotExpired, maskIban, normaliseIban } from "@/server/validation";

describe("IBAN", () => {
  it("accepts a valid Saudi IBAN", () => expect(isValidIban("SA0380000000608010167519")).toBe(true));
  it("accepts spaces and lower case", () => expect(isValidIban("sa03 8000 0000 6080 1016 7519")).toBe(true));
  it("rejects a changed digit", () => expect(isValidIban("SA0380000000608010167518")).toBe(false));
  it("rejects a non-Saudi IBAN", () => expect(isValidIban("GB82WEST12345698765432")).toBe(false));
  it("rejects wrong length", () => expect(isValidIban("SA03800000006080101675")).toBe(false));
  it("normalises", () => expect(normaliseIban(" sa03 8000 0000 6080 1016 7519")).toBe("SA0380000000608010167519"));
  it("masks all but the last 4 digits", () => {
    const m = maskIban("SA0380000000608010167519");
    expect(m.endsWith("7519")).toBe(true);
    expect(m).not.toMatch(/0380|6080|1016/);
  });
});

describe("CR number", () => {
  it("accepts 10 digits", () => expect(isValidCr("1010123456")).toBe(true));
  it("accepts Arabic-Indic digits", () => expect(isValidCr("١٠١٠١٢٣٤٥٦")).toBe(true));
  it("rejects 9 digits", () => expect(isValidCr("101012345")).toBe(false));
  it("rejects letters", () => expect(isValidCr("10101234a6")).toBe(false));
});

describe("national ID / iqama", () => {
  it("accepts a valid citizen ID", () => expect(isValidNationalId("1000000008")).toBe(true));
  it("accepts a valid iqama", () => expect(isValidNationalId("2000000006")).toBe(true));
  it("rejects a bad checksum", () => expect(isValidNationalId("1000000007")).toBe(false));
  it("rejects a wrong first digit", () => expect(isValidNationalId("3000000004")).toBe(false));
});

describe("isNotExpired", () => {
  const today = new Date("2026-12-16T10:00:00Z");
  it("rejects a past date", () => expect(isNotExpired("2020-01-01", today)).toBe(false));
  it("rejects today", () => expect(isNotExpired("2026-12-16", today)).toBe(false));
  it("accepts tomorrow", () => expect(isNotExpired("2026-12-17", today)).toBe(true));
  it("rejects garbage", () => expect(isNotExpired("not-a-date", today)).toBe(false));
});
