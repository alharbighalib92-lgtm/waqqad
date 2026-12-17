export type AccountStatus = "pending" | "under_review" | "documents_required" | "approved" | "rejected" | "suspended";
export type ApplicantPortal = "partner" | "mufassal";

export type Store = {
  id: string;
  tradeName: string;
  city: string;
  description: string;
  bannerUrl: string | null;
  logoUrl: string | null;
  offer: { title: string; percent: number } | null;
};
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
export type OfferScope = "all" | "summer" | "winter";
export type StoreContact = { phone: string | null; whatsapp: string | null; district: string | null; hours: string | null };
export type PublicStorePage = {
  store: { id: string; tradeName: string; city: string; description: string; bannerUrl: string | null; logoUrl: string | null; gallery: string[]; contact: StoreContact };
  offer: { title: string; percent: number; scope: OfferScope; endsOn: string } | null;
  fabrics: (Fabric & { salePrice: number | null })[];
  options: { code: string; part: OptionPart; name: string; extra: number }[];
};

/** Store front as the partner edits it. */
export type MediaKind = "banner" | "logo" | "gallery";
export type StoreMedia = { id: string; kind: MediaKind; url: string };
export type StoreProfile = { contactPhone: string | null; whatsapp: string | null; district: string | null; hours: string | null };
/** scheduled: starts later; unseen: within its dates but no visible fabric falls under it; live: customers see it; ended: past. */
export type OfferState = "scheduled" | "unseen" | "live" | "ended";
export type StoreOffer = { title: string; percent: number; scope: OfferScope; startsOn: string; endsOn: string; state: OfferState };
export type StoreOfferInput = { title: string; percent: string; scope: OfferScope; startsOn: string; endsOn: string };
export type StoreFront = { profile: StoreProfile; media: StoreMedia[]; offer: StoreOffer | null };
