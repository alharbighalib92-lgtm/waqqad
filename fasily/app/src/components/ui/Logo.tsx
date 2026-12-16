import Link from "next/link";

export function Logo({ href = "/", sub }: { href?: string; sub?: string }) {
  return (
    <Link href={href} className="inline-flex items-baseline gap-2 select-none" aria-label="فَصْلِي">
      <span className="font-[family-name:var(--font-display)] text-[1.6rem] font-bold leading-none">فَصْلِي</span>
      <span className="text-[11px] tracking-[0.2em] text-thread" dir="ltr">FASILY</span>
      {sub ? <span className="text-sm text-thread border-s border-seam ps-2 ms-1">{sub}</span> : null}
    </Link>
  );
}
