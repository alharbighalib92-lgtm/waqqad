import type { ComponentProps } from "react";

/** One field, six digits; the OS can autofill the SMS code. */
export function OtpInput(props: ComponentProps<"input">) {
  return (
    <input
      name="otp"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9٠-٩]{6}"
      maxLength={6}
      required
      dir="ltr"
      placeholder="••••••"
      className="w-full h-16 rounded-[var(--radius-field)] bg-linen text-center text-[1.75rem] tracking-[0.6em] font-semibold outline-none border border-transparent focus:bg-paper focus:border-ink"
      {...props}
    />
  );
}
