import { notFound } from "next/navigation";
import { requirePortal } from "@/server/access";
import { PERMISSIONS, PERMISSION_LABELS } from "@/server/access-core";
import { listStaff } from "@/server/staff";
import { formatPhone } from "@/server/phone";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { savePermissionsAction, toggleStaffAction } from "@/app/owner/actions";
import { CreateStaffForm } from "./CreateStaffForm";

export const metadata = { title: "الموظفون والصلاحيات" };

export default async function StaffPage() {
  const user = await requirePortal("owner");
  if (user.kind !== "owner") notFound();
  const staff = await listStaff();
  return (
    <div className="space-y-8">
      <div>
        <h1 className="t-title">الموظفون والصلاحيات</h1>
        <p className="t-body text-thread mt-1">المالك وحده يضيف الموظفين ويمنح الصلاحيات، وكل تغيير يُسجَّل باسمه. الصلاحية تُفحص في الخادم، لا بإخفاء الأزرار.</p>
      </div>
      <Sheet>
        <h2 className="t-head mb-4">موظف جديد</h2>
        <CreateStaffForm />
      </Sheet>
      {staff.length === 0 ? (
        <p className="t-small">لا يوجد موظفون بعد.</p>
      ) : (
        <div className="space-y-4">
          {staff.map((m) => (
            <Sheet key={m.id} className={m.disabled ? "opacity-60" : ""}>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <p className="t-head">{m.fullName}{m.disabled ? <span className="ms-2 t-small">(موقوف)</span> : null}</p>
                  <p className="t-small" dir="ltr">{formatPhone(m.phone)}</p>
                </div>
                <form action={toggleStaffAction}>
                  <input type="hidden" name="userId" value={m.id} />
                  <input type="hidden" name="disable" value={m.disabled ? "0" : "1"} />
                  <Button size="sm" variant={m.disabled ? "secondary" : "danger"}>{m.disabled ? "إعادة التفعيل" : "إيقاف الدخول"}</Button>
                </form>
              </div>
              <form action={savePermissionsAction}>
                <input type="hidden" name="userId" value={m.id} />
                <fieldset className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
                  <legend className="sr-only">صلاحيات {m.fullName}</legend>
                  {PERMISSIONS.map((p) => (
                    <label key={p} className="flex items-center gap-3 py-2 cursor-pointer">
                      <input type="checkbox" name="permission" value={p} defaultChecked={m.permissions.includes(p)} className="size-5 accent-ink" />
                      <span>{PERMISSION_LABELS[p]}</span>
                    </label>
                  ))}
                </fieldset>
                <div className="mt-4"><Button size="sm" variant="secondary">حفظ الصلاحيات</Button></div>
              </form>
            </Sheet>
          ))}
        </div>
      )}
    </div>
  );
}
