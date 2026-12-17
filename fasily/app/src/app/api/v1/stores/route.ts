import { apiStores, apiPreflight } from "@/server/api-v1";

export const GET = (req: Request) => apiStores(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
