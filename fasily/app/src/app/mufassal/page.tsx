import { requirePortal } from "@/server/access";
import { getApplicantOverview } from "@/server/applicants";
import { ApplicantStatus } from "@/components/ApplicantStatus";
import { DocumentUploadForm } from "@/components/DocumentUploadForm";
import { PortalHeader } from "@/components/PortalHeader";
import { mufassalLogoutAction, mufassalUploadAction } from "./actions";

export const metadata = { title: "لوحة المفصّل" };

export default async function MufassalHome() {
  const user = await requirePortal("mufassal");
  const o = (await getApplicantOverview("mufassal", user.id))!;
  return (
    <>
      <PortalHeader sub="المفصّل" href="/mufassal" user={user.fullName} logout={mufassalLogoutAction} />
      <main className="max-w-5xl w-full mx-auto px-6 pb-20 pt-6">
        <ApplicantStatus o={o} approvedNote="حسابك معتمد. طلبات القياس تصلك في المرحلة القادمة.">
          {["documents_required", "pending", "under_review"].includes(o.status) ? (
            <DocumentUploadForm action={mufassalUploadAction} expiringType="freelance" types={[{ value: "freelance", label: "وثيقة العمل الحر" }, { value: "national_id", label: "الهوية أو الإقامة" }, { value: "iban_certificate", label: "شهادة الآيبان" }, { value: "photo", label: "الصورة الشخصية" }]} />
          ) : null}
        </ApplicantStatus>
      </main>
    </>
  );
}
