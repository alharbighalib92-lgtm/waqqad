import { uploadRequestedDocument, type AccountKind } from "./accounts";
import { fromFormFile } from "./files";

export async function handleUpload(kind: AccountKind, userId: string, fd: FormData) {
  const file = await fromFormFile(fd.get("file"));
  if (!file) return { error: "اختر ملفاً." };
  const r = await uploadRequestedDocument({
    kind,
    userId,
    docType: String(fd.get("docType") ?? ""),
    file,
    expiresOn: String(fd.get("expiresOn") ?? "") || null,
  });
  return r.ok ? { ok: true } : { error: r.error };
}
