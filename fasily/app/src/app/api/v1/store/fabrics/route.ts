import { apiStoreFabricCreate, apiPreflight } from "@/server/api-v1";

export const POST = (req: Request) => apiStoreFabricCreate(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
