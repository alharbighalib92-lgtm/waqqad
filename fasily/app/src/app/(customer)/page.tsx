import Link from "next/link";
import { Logo } from "@/components/ui/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { getSession } from "@/server/session";

export default async function Home() {
  const s = await getSession("customer");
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

      <section className="flex-1 max-w-6xl w-full mx-auto px-6 pt-10 sm:pt-20 pb-16 grid lg:grid-cols-[1.1fr_1fr] gap-14 items-center">
        <div>
          <h1 className="t-display">ثوبك على مقاسك،<br />من أول قياس إلى آخر غرزة.</h1>
          <p className="t-body text-thread mt-5 max-w-[34ch]">
            اختر متجرك وقماشك، وخذ مقاساتك بالكاميرا أو بزيارة مفصّل إلى بيتك، ويصلك ثوبك جاهزاً.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <ButtonLink href="/stores" size="lg">تصفّح المتاجر</ButtonLink>
            {s ? null : <ButtonLink href="/register" size="lg" variant="secondary">إنشاء حساب</ButtonLink>}
          </div>
        </div>
        <ThobeMark />
      </section>

      <section className="border-t border-seam">
        <div className="max-w-6xl mx-auto px-6 py-10 grid sm:grid-cols-2 gap-6">
          <Link href="/partner/apply" className="group rounded-[var(--radius-sheet)] bg-linen p-7 hover:bg-[#ececee] transition-colors">
            <p className="t-head">لأصحاب محلات الثياب</p>
            <p className="t-small mt-1">سجّل متجرك واستقبل طلبات التفصيل من عملاء فَصْلِي.</p>
            <span className="inline-block mt-5 font-semibold underline underline-offset-4">سجّل متجرك</span>
          </Link>
          <Link href="/mufassal/apply" className="group rounded-[var(--radius-sheet)] bg-ink text-paper p-7 hover:bg-[#1c1c1c] transition-colors">
            <p className="t-head">المفصّل</p>
            <p className="text-[0.875rem] leading-relaxed text-paper/70 mt-1">قدّم خدمة القياس المنزلي واكسب عن كل زيارة.</p>
            <span className="inline-block mt-5 font-semibold underline underline-offset-4">انضم كمفصّل</span>
          </Link>
        </div>
      </section>
      <footer className="px-6 py-8 text-center t-small">فَصْلِي — صُنع في المملكة العربية السعودية</footer>
    </main>
  );
}

// Long-sleeved thobe silhouette: shoulders, sleeves to the wrist, straight body to the ankle.
const THOBE =
  "M118 22 L150 40 L182 22 L228 40 L268 300 L240 306 L216 150 L224 384 L76 384 L84 150 L60 306 L32 300 L72 40 Z";

/** A thobe drawn as a single stitched outline: the brand's seam device at full scale. */
function ThobeMark() {
  return (
    <div className="relative mx-auto w-full max-w-[380px] aspect-[3/4]" aria-hidden>
      <svg viewBox="0 0 300 400" className="w-full h-full">
        <path d={THOBE} fill="#f4f4f5" />
        <path d={THOBE} fill="none" stroke="#000" strokeWidth="2.2" strokeDasharray="9 7" strokeLinejoin="round" />
        <path d="M150 40 L150 150" stroke="#000" strokeWidth="2.2" strokeDasharray="9 7" />
        <circle cx="150" cy="72" r="3.2" fill="#000" />
        <circle cx="150" cy="100" r="3.2" fill="#000" />
        <circle cx="150" cy="128" r="3.2" fill="#000" />
        <path d="M118 22 Q150 58 182 22" fill="none" stroke="#000" strokeWidth="2.2" />
      </svg>
    </div>
  );
}
