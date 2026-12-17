import { apiFabricMedia } from "@/server/api-v1";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return apiFabricMedia(req, (await params).id);
}
