import { requirePortal } from "@/server/access";
import { getApplicantOverview } from "@/server/applicants";
import { ApplicantStatus } from "@/components/ApplicantStatus";
import { PortalHeader } from "@/components/PortalHeader";
import { mufassalLogoutAction } from "./actions";

export const metadata = { title: "لوحة المفصّل" };

export default async function MufassalHome() {
  const user = await requirePortal("mufassal");
  const o = (await getApplicantOverview("mufassal", user.id))!;
  return (
    <>
      <PortalHeader sub="المفصّل" href="/mufassal" user={user.fullName} logout={mufassalLogoutAction} />
      <main className="max-w-5xl w-full mx-auto px-6 pb-20 pt-6">
        <ApplicantStatus o={o} approvedNote="حسابك معتمد. طلبات القياس تصلك في المرحلة القادمة." />
      </main>
    </>
  );
}
