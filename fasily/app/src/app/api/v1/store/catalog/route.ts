import { apiStoreCatalog, apiPreflight } from "@/server/api-v1";

export const GET = (req: Request) => apiStoreCatalog(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
