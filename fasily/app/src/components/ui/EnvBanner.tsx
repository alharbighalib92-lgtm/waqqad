import { config } from "@/server/config";

/** Shown on every page outside production so test data is never mistaken for real data (spec §11). */
export function EnvBanner() {
  if (config().appEnv === "production") return null;
  return (
    <div role="note" className="bg-ink text-paper text-center text-[13px] py-1.5">
      بيئة اختبار — البيانات هنا ليست حقيقية
    </div>
  );
}
