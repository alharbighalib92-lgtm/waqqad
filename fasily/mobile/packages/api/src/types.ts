export type AccountStatus = "pending" | "under_review" | "documents_required" | "approved" | "rejected" | "suspended";
export type ApplicantPortal = "partner" | "mufassal";

export type Store = { id: string; tradeName: string; city: string; description: string };
export type CustomerProfile = { fullName: string; phone: string; email: string | null; customerNo: string; createdAt: string };

export type ApplicantAccount = {
  kind: ApplicantPortal;
  id: string;
  displayName: string;
  status: AccountStatus;
  statusReason: string | null;
  createdAt: string;
  history: { from: AccountStatus | null; to: AccountStatus; reason: string | null; at: string }[];
  documents: { id: string; docType: string; label: string; originalName: string; expiresOn: string | null; createdAt: string }[];
  canUpload: boolean;
  uploadTypes: { docType: string; label: string; needsExpiry: boolean }[];
};

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string; errors?: Record<string, string> };
