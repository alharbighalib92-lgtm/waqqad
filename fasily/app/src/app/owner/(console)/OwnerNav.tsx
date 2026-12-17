"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function OwnerNav({ items }: { items: { href: string; label: string; badge?: number }[] }) {
  const path = usePathname();
  return (
    <nav aria-label="أقسام الإدارة" className="flex lg:flex-col gap-1 overflow-x-auto -mx-6 px-6 lg:mx-0 lg:px-0">
      {items.map((it) => {
        const active = it.href === "/owner" ? path === "/owner" : path.startsWith(it.href);
        return (
          <Link
            key={it.href}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className={`shrink-0 flex items-center justify-between gap-3 rounded-xl px-4 h-11 text-[0.9375rem] transition-colors ${
              active ? "bg-ink text-paper font-semibold" : "text-ink hover:bg-linen"
            }`}
          >
            <span>{it.label}</span>
            {it.badge ? (
              <span className={`min-w-6 h-6 px-1.5 rounded-full text-xs font-semibold inline-flex items-center justify-center ${active ? "bg-paper text-ink" : "bg-ink text-paper"}`}>
                {it.badge}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
