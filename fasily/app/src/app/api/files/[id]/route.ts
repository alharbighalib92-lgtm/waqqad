import { NextResponse, type NextRequest } from "next/server";
import { getSession, type Portal } from "@/server/session";
import { readDocumentForUser } from "@/server/files";

const PORTALS: Portal[] = ["owner", "partner", "mufassal"];

/** Private documents: never under /public, always through this authorised route (spec §7.2). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const as = req.nextUrl.searchParams.get("as") as Portal | null;
  const portal: Portal = as && PORTALS.includes(as) ? as : "owner";
  const s = await getSession(portal);
  if (!s) return new NextResponse("Not found", { status: 404 });
  const doc = await readDocumentForUser(id, s.user.id);
  if (!doc) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(doc.bytes), {
    headers: {
      "Content-Type": doc.mime,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(doc.name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
