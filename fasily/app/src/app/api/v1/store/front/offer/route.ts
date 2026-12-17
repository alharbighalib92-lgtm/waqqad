import { apiStoreFrontOffer, apiPreflight } from "@/server/api-v1";

export const POST = (req: Request) => apiStoreFrontOffer(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
