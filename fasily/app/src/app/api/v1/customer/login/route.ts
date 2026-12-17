import { apiCustomerLogin, apiPreflight } from "@/server/api-v1";

export const POST = (req: Request) => apiCustomerLogin(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
