import type { ApiResult, ApplicantAccount, ApplicantPortal, CatalogOption, CustomerProfile, Fabric, FabricInput, MediaKind, PublicStorePage, Store, StoreFront, StoreMedia, StoreOffer, StoreOfferInput, StoreProfile } from "./types";

/** The FASILY server. Set EXPO_PUBLIC_API_URL per build; the default suits a local development server. */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000").replace(/\/$/, "");

async function call<T>(path: string, init: { json?: unknown; form?: FormData; token?: string | null } = {}): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  let body: string | FormData | undefined;
  if (init.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.json);
  } else if (init.form) body = init.form;
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  try {
    const r = await fetch(`${API_URL}/api/v1/${path}`, { method: body === undefined ? "GET" : "POST", headers, body });
    const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (!r.ok) {
      const errors = data.errors as Record<string, string> | undefined;
      return { ok: false, status: r.status, error: (data.error as string) ?? (errors ? "راجع الحقول المظللة." : "تعذّر إتمام الطلب. حاول مرة أخرى."), errors };
    }
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, status: 0, error: "لا يوجد اتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى." };
  }
}

type Sent = { ok: true; phone: string; devCode: string | null };

export const api = {
  stores: () => call<{ stores: Store[] }>("stores"),
  storePage: (id: string) => call<PublicStorePage>(`stores/${encodeURIComponent(id)}`),
  /** Store catalogue management: partner token, approved stores only. */
  store: (token: string) => ({
    catalog: () => call<{ fabrics: Fabric[]; options: CatalogOption[] }>("store/catalog", { token }),
    createFabric: (f: FabricInput) => call<{ fabric: Fabric }>("store/fabrics", { json: f, token }),
    updateFabric: (id: string, f: FabricInput) => call<{ fabric: Fabric }>(`store/fabrics/${id}`, { json: f, token }),
    deleteFabric: (id: string) => call<{ ok: true }>(`store/fabrics/${id}/delete`, { json: {}, token }),
    addPhoto: (id: string, form: FormData) => call<{ fabric: Fabric }>(`store/fabrics/${id}/photos`, { form, token }),
    removePhoto: (id: string, photoId: string) => call<{ fabric: Fabric }>(`store/fabrics/${id}/photos/${photoId}/delete`, { json: {}, token }),
    setOptions: (options: { code: string; extra: string }[]) => call<{ ok: true }>("store/options", { json: { options }, token }),
    front: () => call<StoreFront>("store/front", { token }),
    saveFrontProfile: (p: { contactPhone: string; whatsapp: string; district: string; hours: string }) => call<{ profile: StoreProfile }>("store/front/profile", { json: p, token }),
    addFrontMedia: (kind: MediaKind, form: FormData) => {
      form.set("kind", kind);
      return call<{ media: StoreMedia[] }>("store/front/media", { form, token });
    },
    removeFrontMedia: (id: string) => call<{ media: StoreMedia[] }>(`store/front/media/${id}/delete`, { json: {}, token }),
    setOffer: (o: StoreOfferInput) => call<{ offer: StoreOffer }>("store/front/offer", { json: o, token }),
    clearOffer: () => call<{ ok: true }>("store/front/offer/delete", { json: {}, token }),
  }),
  logout: (token: string) => call<{ ok: true }>("session/logout", { json: {}, token }),
  customer: {
    sendCode: (phone: string, purpose: "register" | "login") => call<Sent>("customer/otp", { json: { phone, purpose } }),
    register: (b: { fullName: string; phone: string; email?: string; otp: string }) => call<{ token: string }>("customer/register", { json: b }),
    login: (phone: string, otp: string) => call<{ token: string }>("customer/login", { json: { phone, otp } }),
    me: (token: string) => call<{ profile: CustomerProfile }>("customer/me", { token }),
  },
  applicant: (portal: ApplicantPortal) => ({
    sendCode: (phone: string) => call<Sent>(`${portal}/apply-otp`, { json: { phone } }),
    apply: (form: FormData) => call<{ token: string }>(`${portal}/apply`, { form }),
    login: (phone: string, password: string) => call<{ challenge: string; phone: string; devCode: string | null }>(`${portal}/login`, { json: { phone, password } }),
    verify: (challenge: string, otp: string) => call<{ token: string }>(`${portal}/login/verify`, { json: { challenge, otp } }),
    me: (token: string) => call<{ account: ApplicantAccount; user: { fullName: string; phone: string } }>(`${portal}/me`, { token }),
    upload: (form: FormData, token: string) => call<{ ok: true }>(`${portal}/documents`, { form, token }),
  }),
};

/** Absolute URL for a server path such as /api/v1/media/fabric/<id>. */
export const mediaUrl = (path: string) => `${API_URL}${path}`;
