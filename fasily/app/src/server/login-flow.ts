import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { LoginState } from "@/components/PasswordLoginForm";
import { config } from "./config";
import { startPasswordLogin, finishPasswordLogin, type PasswordPortal } from "./auth";
import { latestDevCode } from "./sms";
import { createSession } from "./session";

const challengeCookie = (portal: PasswordPortal) => `fs_login_${portal}`;
const HOME: Record<PasswordPortal, string> = { partner: "/partner", mufassal: "/mufassal", owner: "/owner" };

/**
 * Password + SMS sign-in for the store, Mufassal and owner portals. The proof that step 1 passed lives in an
 * httpOnly cookie holding a server-signed challenge; the client-sent form state is used for display only.
 */
export async function passwordLoginStep(portal: PasswordPortal, prev: LoginState, fd: FormData): Promise<LoginState> {
  const jar = await cookies();
  if (prev.stage !== "code") {
    const r = await startPasswordLogin(portal, String(fd.get("phone") ?? ""), String(fd.get("password") ?? ""));
    if (!r.ok)
      return {
        stage: "details",
        error:
          r.reason === "locked" ? "محاولات كثيرة خاطئة. حاول بعد 15 دقيقة."
          : r.reason === "rate_limited" ? "طلبت رموزاً كثيرة. حاول بعد 10 دقائق."
          : "رقم الجوال أو كلمة المرور غير صحيحة.",
      };
    jar.set(challengeCookie(portal), r.challenge, { httpOnly: true, sameSite: "strict", secure: config().appEnv === "production", path: "/", maxAge: 600 });
    return { stage: "code", phone: r.phone, devCode: await latestDevCode(r.phone) };
  }
  const r = await finishPasswordLogin(portal, jar.get(challengeCookie(portal))?.value ?? "", String(fd.get("otp") ?? ""));
  if (!r.ok) return { stage: "code", phone: prev.phone, error: "الرمز غير صحيح أو انتهت صلاحيته." };
  jar.delete(challengeCookie(portal));
  await createSession(r.userId, portal);
  redirect(HOME[portal]);
}
