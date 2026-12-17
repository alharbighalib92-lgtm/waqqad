import { apiPublicStore, apiPreflight } from "@/server/api-v1";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return apiPublicStore(req, (await params).id);
}
export const OPTIONS = (req: Request) => apiPreflight(req);
