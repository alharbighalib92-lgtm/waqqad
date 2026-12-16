import { Logo } from "@/components/ui/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { getSession } from "@/server/session";
import { listPublicStores } from "@/server/partners";

export const metadata = { title: "المتاجر" };

/** Visitor-visible: only stores the owner approved (D4). Browsing needs no account; ordering will. */
export default async function StoresPage() {
  const [s, stores] = await Promise.all([getSession("customer"), listPublicStores()]);
  return (
    <main className="flex-1 flex flex-col">
      <header className="px-6 py-5 flex items-center justify-between max-w-6xl w-full mx-auto">
        <Logo />
        <nav className="flex items-center gap-1">
          {s ? (
            <ButtonLink href="/account" variant="secondary" size="sm">حسابي</ButtonLink>
          ) : (
            <>
              <ButtonLink href="/login" variant="ghost" size="sm">دخول</ButtonLink>
              <ButtonLink href="/register" size="sm">إنشاء حساب</ButtonLink>
            </>
          )}
        </nav>
      </header>
      <section className="max-w-6xl w-full mx-auto px-6 pt-8 pb-20">
        <h1 className="t-title">المتاجر</h1>
        <p className="t-body text-thread mt-1">كل متجر هنا راجعنا سجله التجاري وحسابه البنكي قبل ظهوره.</p>
        {stores.length === 0 ? (
          <div className="mt-10 rounded-[var(--radius-sheet)] border border-dashed border-seam p-12 text-center">
            <p className="t-head">لا توجد متاجر معتمدة بعد</p>
            <p className="t-small mt-1">نراجع طلبات المتاجر الآن. تملك محلاً؟ سجّله ليظهر هنا بعد الاعتماد.</p>
            <div className="mt-5"><ButtonLink href="/partner/apply" variant="secondary" size="sm">سجّل متجرك</ButtonLink></div>
          </div>
        ) : (
          <ul className="mt-8 grid sm:grid-cols-2 lg:grid-cols-3 gap-5" data-testid="stores">
            {stores.map((st) => (
              <li key={st.id} className="rounded-[var(--radius-sheet)] border border-seam p-6">
                <p className="t-head">{st.tradeName}</p>
                <p className="t-small mt-0.5">{st.city}</p>
                {st.description ? <p className="t-body text-thread mt-3 line-clamp-3">{st.description}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
