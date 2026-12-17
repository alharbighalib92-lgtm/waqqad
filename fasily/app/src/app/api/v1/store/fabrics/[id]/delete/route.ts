import { apiStoreFabricDelete, apiPreflight } from "@/server/api-v1";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return apiStoreFabricDelete(req, (await params).id);
}
export const OPTIONS = (req: Request) => apiPreflight(req);
