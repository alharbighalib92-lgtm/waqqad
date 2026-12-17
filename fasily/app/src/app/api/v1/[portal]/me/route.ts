import { apiApplicantMe, apiPreflight } from "@/server/api-v1";

export async function GET(req: Request, { params }: { params: Promise<{ portal: string }> }) {
  return apiApplicantMe(req, (await params).portal);
}
export const OPTIONS = (req: Request) => apiPreflight(req);
