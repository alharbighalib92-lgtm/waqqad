import { requirePortal } from "@/server/access";
import { getApplicantOverview } from "@/server/applicants";
import { ApplicantStatus } from "@/components/ApplicantStatus";
import { PortalHeader } from "@/components/PortalHeader";
import { partnerLogoutAction } from "./actions";

export const metadata = { title: "لوحة المتجر" };

export default async function PartnerHome() {
  const user = await requirePortal("partner");
  const o = (await getApplicantOverview("partner", user.id))!;
  return (
    <>
      <PortalHeader sub="الشركاء" href="/partner" user={user.fullName} logout={partnerLogoutAction} />
      <main className="max-w-5xl w-full mx-auto px-6 pb-20 pt-6">
        <ApplicantStatus o={o} approvedNote="متجرك ظاهر للعملاء. إدارة الطلبات والمنتجات تصل في المرحلة القادمة." />
      </main>
    </>
  );
}
