import Link from "next/link";

/** The calligraphic «فصّلي» mark (design/brand/fasily-logo.svg) with FASILY and an optional section name. */
export function Logo({ href = "/", sub }: { href?: string; sub?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2 select-none" aria-label="فَصْلِي">
      {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG mark, no optimisation needed */}
      <img src="/fasily-logo.svg" alt="" width={36} height={45} className="h-[45px] w-auto" />
      <span className="text-[11px] tracking-[0.2em] text-thread" dir="ltr">FASILY</span>
      {sub ? <span className="text-sm text-thread border-s border-seam ps-2 ms-1">{sub}</span> : null}
    </Link>
  );
}
