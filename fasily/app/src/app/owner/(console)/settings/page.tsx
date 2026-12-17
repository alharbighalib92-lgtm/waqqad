import { notFound } from "next/navigation";
import { requirePortal } from "@/server/access";
import { getSession } from "@/server/session";
import { stepUpActive, STEP_UP_MINUTES } from "@/server/settings-admin";
import { can } from "@/server/access-core";
import { getAllSettings, listSettingHistory } from "@/server/settings";
import { SETTING_DEFAULTS, type SettingKey } from "@/server/settings-catalog";
import { Sheet } from "@/components/ui/Sheet";
import { SettingEditor } from "./SettingEditor";

export const metadata = { title: "الإعدادات" };

const fmtDate = (d: Date) => new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" }).format(d);

function display(unit: string, v: unknown): string {
  if (v === null || v === undefined) return "بلا حد";
  switch (unit) {
    case "percent": return `${+(Number(v) * 100).toFixed(4)}٪`;
    case "sar": return `${v} ر.س`;
    case "bool": return v ? "مفعّل" : "متوقف";
    case "hours": return `${v} ساعة`;
    case "days": return `${(v as number[]).join("، ")} يوم`;
    default: return String(v);
  }
}

function rawFor(unit: string, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (unit === "percent") return String(+(Number(v) * 100).toFixed(4));
  if (unit === "days") return (v as number[]).join(", ");
  return String(v);
}

const GROUPS = [
  { id: "finance", perm: "settings.finance", title: "الإعدادات المالية", note: "العمولة والرسوم والأسعار. تحتاج صلاحية مالية ورمز تحقق." },
  { id: "operations", perm: "settings.operations", title: "إعدادات التشغيل", note: "المهل والتنبيهات." },
] as const;

export default async function SettingsPage() {
  const user = await requirePortal("owner");
  const allowed = { finance: await can(user.id, "settings.finance"), operations: await can(user.id, "settings.operations") };
  if (!allowed.finance && !allowed.operations) notFound();
  const session = await getSession("owner");
  const verified = await stepUpActive(session?.sessionId ?? "");
  const values = await getAllSettings();
  const history = await listSettingHistory();
  const keys = Object.keys(SETTING_DEFAULTS) as SettingKey[];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="t-title">الإعدادات</h1>
        <p className="t-body text-thread mt-1">كل رقم في المنصة يُدار من هنا، لا من الكود. أي تغيير يُطبَّق على الطلبات الجديدة فقط، ويُحفظ معه القديم والجديد والوقت ومن غيّره.</p>
        <p className="t-small mt-2">{verified ? `جلستك موثّقة: لا حاجة لرمز جديد لمدة ${STEP_UP_MINUTES} دقائق من آخر تحقق.` : `يكفي رمز واحد لكل ${STEP_UP_MINUTES} دقائق من التعديلات.`}</p>
      </div>
      {GROUPS.filter((g) => allowed[g.id]).map((g) => (
        <Sheet key={g.id}>
          <h2 className="t-head">{g.title}</h2>
          <p className="t-small mb-2">{g.note}</p>
          <ul className="divide-y divide-seam">
            {keys.filter((k) => SETTING_DEFAULTS[k].group === g.id).map((k) => {
              const def = SETTING_DEFAULTS[k];
              const last = history.find((h) => h.key === k);
              return (
                <li key={k} className="py-4 flex flex-wrap items-center gap-x-6 gap-y-2" data-setting={k}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{def.label}</p>
                    <p className="t-small">{last ? `آخر تعديل ${fmtDate(last.at)} بواسطة ${last.actorName}` : "القيمة الأولية"}</p>
                  </div>
                  <span className="t-head tabular-nums" data-value>{display(def.unit, values[k])}</span>
                  <SettingEditor settingKey={k} unit={def.unit} raw={rawFor(def.unit, values[k])} allowEmpty={def.initial === null} verified={verified} />
                </li>
              );
            })}
          </ul>
        </Sheet>
      ))}
      <Sheet>
        <h2 className="t-head mb-3">سجل التعديلات</h2>
        {history.filter((h) => allowed[SETTING_DEFAULTS[h.key as SettingKey]?.group as "finance" | "operations"]).length === 0 ? (
          <p className="t-small">لم يُعدَّل أي إعداد بعد.</p>
        ) : (
          <table className="w-full text-sm" data-testid="settings-history">
            <thead className="text-thread">
              <tr><th className="text-start font-medium py-2">الإعداد</th><th className="text-start font-medium py-2">من</th><th className="text-start font-medium py-2">إلى</th><th className="text-start font-medium py-2 hidden sm:table-cell">بواسطة</th><th className="text-start font-medium py-2 hidden md:table-cell">الوقت</th></tr>
            </thead>
            <tbody className="divide-y divide-seam">
              {history.filter((h) => allowed[SETTING_DEFAULTS[h.key as SettingKey]?.group as "finance" | "operations"]).map((h, i) => {
                const def = SETTING_DEFAULTS[h.key as SettingKey];
                return (
                  <tr key={i}>
                    <td className="py-2.5">{def.label}</td>
                    <td className="py-2.5 text-thread tabular-nums">{display(def.unit, h.oldValue)}</td>
                    <td className="py-2.5 font-semibold tabular-nums">{display(def.unit, h.newValue)}</td>
                    <td className="py-2.5 hidden sm:table-cell">{h.actorName}</td>
                    <td className="py-2.5 hidden md:table-cell text-thread">{fmtDate(h.at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Sheet>
    </div>
  );
}
