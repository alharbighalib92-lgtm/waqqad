import type { ReactNode } from "react";

export function Notice({ tone = "info", children }: { tone?: "info" | "error" | "success"; children: ReactNode }) {
  const cls =
    tone === "error"
      ? "bg-alert/8 text-alert border-alert/25"
      : tone === "success"
        ? "bg-ok/8 text-ok border-ok/25"
        : "bg-linen text-ink border-seam";
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-2xl border px-4 py-3 text-[0.9375rem] ${cls}`}>
      {children}
    </div>
  );
}
