import { apiCustomerMe, apiPreflight } from "@/server/api-v1";

export const GET = (req: Request) => apiCustomerMe(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
