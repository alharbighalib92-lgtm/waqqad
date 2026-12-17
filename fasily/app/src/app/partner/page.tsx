import { requirePortal } from "@/server/access";
import { getApplicantOverview } from "@/server/applicants";
import { ApplicantStatus } from "@/components/ApplicantStatus";
import { DocumentUploadForm } from "@/components/DocumentUploadForm";
import { PortalHeader } from "@/components/PortalHeader";
import { partnerLogoutAction, partnerUploadAction } from "./actions";

export const metadata = { title: "لوحة المتجر" };

export default async function PartnerHome() {
  const user = await requirePortal("partner");
  const o = (await getApplicantOverview("partner", user.id))!;
  return (
    <>
      <PortalHeader sub="الشركاء" href="/partner" user={user.fullName} logout={partnerLogoutAction} />
      <main className="max-w-5xl w-full mx-auto px-6 pb-20 pt-6">
        <ApplicantStatus o={o} approvedNote="متجرك ظاهر للعملاء. إدارة الطلبات والمنتجات تصل في المرحلة القادمة.">
          {["documents_required", "pending", "under_review"].includes(o.status) ? (
            <DocumentUploadForm action={partnerUploadAction} expiringType="cr" types={[{ value: "cr", label: "السجل التجاري" }, { value: "iban_certificate", label: "شهادة الآيبان" }, { value: "ownership", label: "إثبات الملكية أو التفويض" }]} />
          ) : null}
        </ApplicantStatus>
      </main>
    </>
  );
}
