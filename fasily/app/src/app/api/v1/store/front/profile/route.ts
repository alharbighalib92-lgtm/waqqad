import { apiStoreFrontProfile, apiPreflight } from "@/server/api-v1";

export const POST = (req: Request) => apiStoreFrontProfile(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
