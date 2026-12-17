import { apiApplicantDocuments, apiPreflight } from "@/server/api-v1";

export async function POST(req: Request, { params }: { params: Promise<{ portal: string }> }) {
  return apiApplicantDocuments(req, (await params).portal);
}
export const OPTIONS = (req: Request) => apiPreflight(req);
