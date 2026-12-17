import type { ReactNode } from "react";
import { Logo } from "@/components/ui/Logo";

/** Centered, single-column frame for sign-in and sign-up screens. */
export function AuthShell({ title, lead, children, footer, logoSub, logoHref, wide }: { title: string; lead?: string; children: ReactNode; footer?: ReactNode; logoSub?: string; logoHref?: string; wide?: boolean }) {
  return (
    <main className="flex-1 flex flex-col">
      <header className="px-6 py-5"><Logo sub={logoSub} href={logoHref} /></header>
      <div className="flex-1 flex items-start sm:items-center justify-center px-6 pb-16">
        <div className={`w-full ${wide ? "max-w-[560px]" : "max-w-[440px]"} pt-6 sm:pt-10`}>
          <h1 className="t-title">{title}</h1>
          {lead ? <p className="t-body text-thread mt-2 mb-8">{lead}</p> : <div className="mb-8" />}
          {children}
          {footer ? <div className="mt-8 text-center t-small">{footer}</div> : null}
        </div>
      </div>
    </main>
  );
}
