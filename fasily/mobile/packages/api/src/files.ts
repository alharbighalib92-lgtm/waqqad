/** A file chosen with expo-document-picker. On the web the picker also hands back a real File. */
export type PickedFile = { uri: string; name: string; mimeType?: string | null; size?: number | null; file?: File };

export function appendFile(fd: FormData, field: string, f: PickedFile | null | undefined) {
  if (!f) return;
  if (f.file) fd.append(field, f.file, f.name);
  // React Native's FormData accepts this { uri, name, type } shape for uploads from the device.
  else fd.append(field, { uri: f.uri, name: f.name, type: f.mimeType ?? "application/octet-stream" } as unknown as Blob);
}

export const MAX_DOC_MB = 10;
