import { apiStoreMedia } from "@/server/api-v1";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return apiStoreMedia(req, (await params).id);
}
