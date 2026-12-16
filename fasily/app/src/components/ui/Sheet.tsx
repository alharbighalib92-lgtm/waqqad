import type { ReactNode } from "react";

/** A quiet grouped surface, like an iOS inset group. */
export function Sheet({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[var(--radius-sheet)] bg-linen p-6 sm:p-8 ${className}`}>{children}</section>;
}

/** Rows separated by hairlines inside a sheet. */
export function Rows({ children }: { children: ReactNode }) {
  return <dl className="divide-y divide-seam">{children}</dl>;
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 py-3.5">
      <dt className="text-thread shrink-0">{label}</dt>
      <dd className="font-medium text-end break-all">{children}</dd>
    </div>
  );
}
