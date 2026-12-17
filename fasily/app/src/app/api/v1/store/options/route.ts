import { apiStoreOptions, apiPreflight } from "@/server/api-v1";

export const POST = (req: Request) => apiStoreOptions(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
