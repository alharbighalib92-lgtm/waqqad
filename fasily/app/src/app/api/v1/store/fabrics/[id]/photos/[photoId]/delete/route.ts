import { apiStoreFabricPhotoDelete, apiPreflight } from "@/server/api-v1";

export async function POST(req: Request, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  const p = await params;
  return apiStoreFabricPhotoDelete(req, p.id, p.photoId);
}
export const OPTIONS = (req: Request) => apiPreflight(req);
