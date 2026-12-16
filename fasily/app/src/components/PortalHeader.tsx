import { Logo } from "@/components/ui/Logo";
import { Button } from "@/components/ui/Button";

export function PortalHeader({ sub, href, user, logout }: { sub: string; href: string; user: string; logout: () => Promise<void> }) {
  return (
    <header className="sticky top-0 z-10 bg-paper/80 backdrop-blur-xl border-b border-seam">
      <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
        <Logo href={href} sub={sub} />
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline t-small">{user}</span>
          <form action={logout}><Button variant="ghost" size="sm">خروج</Button></form>
        </div>
      </div>
    </header>
  );
}
