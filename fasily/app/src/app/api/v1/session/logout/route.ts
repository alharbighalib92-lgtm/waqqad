import { apiLogout, apiPreflight } from "@/server/api-v1";

export const POST = (req: Request) => apiLogout(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
