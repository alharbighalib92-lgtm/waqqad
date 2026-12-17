/** +9665XXXXXXXX → 05X XXX XXXX for display. */
export function displayPhone(p: string): string {
  const m = /^\+966(5\d)(\d{3})(\d{4})$/.exec(p);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : p;
}

export function formatDate(iso: string, withTime = false): string {
  const d = new Date(iso);
  try {
    return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", ...(withTime ? { timeStyle: "short" } : {}), timeZone: "Asia/Riyadh" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** 18000 → "180 ر.س", 18050 → "180.50 ر.س". */
export function formatSar(halalas: number): string {
  const whole = Math.floor(halalas / 100);
  const frac = halalas % 100;
  const n = whole.toLocaleString("en-US");
  return `${frac ? `${n}.${String(frac).padStart(2, "0")}` : n} ر.س`;
}

/** Halalas back to the editable riyal text the server accepts. */
export const riyalsText = (halalas: number) => (halalas % 100 ? (halalas / 100).toFixed(2) : String(halalas / 100));

export const SEASON_LABEL = { summer: "صيفي", winter: "شتوي", all: "لكل المواسم" } as const;
export const PART_LABEL = { collar: "الياقة", chest: "الصدر", pocket: "الجيب", sleeve: "الكم" } as const;
export const OFFER_SCOPE_LABEL = { all: "كل الأقمشة", summer: "الأقمشة الصيفية", winter: "الأقمشة الشتوية" } as const;
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
/** "2026-12-31" → "31 ديسمبر 2026" (reads correctly inside Arabic text, unlike a dashed date). */
export function dayText(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? ""} ${m[1]}` : iso;
}
/** "خصم 20% على الأقمشة الصيفية حتى 31 ديسمبر 2026" */
export const offerLine = (o: { percent: number; scope: keyof typeof OFFER_SCOPE_LABEL; endsOn: string }) =>
  `خصم ${o.percent}% على ${OFFER_SCOPE_LABEL[o.scope]} حتى ${dayText(o.endsOn)}`;
