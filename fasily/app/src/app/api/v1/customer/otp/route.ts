import { apiCustomerOtp, apiPreflight } from "@/server/api-v1";

export const POST = (req: Request) => apiCustomerOtp(req);
export const OPTIONS = (req: Request) => apiPreflight(req);
