import { apiStoreFrontOfferDelete, apiPreflight } from "@/server/api-v1";

export const POST = (req: Request) => apiStoreFrontOfferDelete(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
