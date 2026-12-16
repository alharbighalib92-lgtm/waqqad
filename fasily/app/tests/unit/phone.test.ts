import { describe, it, expect } from "vitest";
import { normalisePhone } from "@/server/phone";

describe("normalisePhone", () => {
  it.each(["0501234567", "501234567", "+966501234567", "00966501234567", "966501234567", " 050 123 4567 ", "٠٥٠١٢٣٤٥٦٧", "۰۵۰۱۲۳۴۵۶۷"])(
    "normalises %s",
    (input) => expect(normalisePhone(input)).toBe("+966501234567"),
  );
  it.each(["0401234567", "05012345", "+971501234567", "", "abc", "05012345678"])("rejects %s", (input) =>
    expect(normalisePhone(input)).toBeNull(),
  );
});
