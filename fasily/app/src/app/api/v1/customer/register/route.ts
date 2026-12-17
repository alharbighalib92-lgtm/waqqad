import { apiCustomerRegister, apiPreflight } from "@/server/api-v1";

export const POST = (req: Request) => apiCustomerRegister(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
