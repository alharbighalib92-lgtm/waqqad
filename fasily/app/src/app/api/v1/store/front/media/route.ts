import { apiStoreFrontMedia, apiPreflight } from "@/server/api-v1";

export const POST = (req: Request) => apiStoreFrontMedia(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
