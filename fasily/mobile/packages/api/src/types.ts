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

export type Season = "summer" | "winter" | "all";
export type OptionPart = "collar" | "chest" | "pocket" | "sleeve";
/** price is in halalas: the full thobe price including tailoring (D33). */
export type Fabric = { id: string; name: string; season: Season; color: string; material: string; price: number; active: boolean; photos: { id: string; url: string }[] };
export type CatalogOption = { code: string; part: OptionPart; name: string; offered: boolean; extra: number };
export type FabricInput = { name: string; season: Season; color: string; material: string; price: string; active?: boolean };
export type PublicStorePage = {
  store: Store;
  fabrics: Fabric[];
  options: { code: string; part: OptionPart; name: string; extra: number }[];
};
