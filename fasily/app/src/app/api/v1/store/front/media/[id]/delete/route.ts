import { apiStoreFrontMediaDelete, apiPreflight } from "@/server/api-v1";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return apiStoreFrontMediaDelete(req, (await params).id);
}
export const OPTIONS = (req: Request) => apiPreflight(req);
