import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { PickedFile } from "@fasily/api";

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/**
 * Lets the partner choose one photo, then re-encodes it as an upright JPEG whose long edge is at most
 * `maxEdge`, so full camera photos fit the server's 5 MB limit. Returns null when nothing was chosen.
 * Throws "too-large" or "unreadable" for the caller to explain.
 */
export async function pickPhoto(maxEdge = 1800): Promise<PickedFile | null> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 1, // compressed once, below
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  if (res.canceled || !res.assets[0]) return null;
  const a = res.assets[0];
  let photo: PickedFile;
  try {
    const ctx = ImageManipulator.manipulate(a.uri);
    if (Math.max(a.width, a.height) > maxEdge) ctx.resize(a.width >= a.height ? { width: maxEdge } : { height: maxEdge });
    const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.82 });
    if (Platform.OS !== "web") photo = { uri: out.uri, name: "photo.jpg", mimeType: "image/jpeg" };
    else {
      const blob = await (await fetch(out.uri)).blob();
      photo = { uri: out.uri, name: "photo.jpg", mimeType: "image/jpeg", size: blob.size, file: new File([blob], "photo.jpg", { type: "image/jpeg" }) };
    }
  } catch {
    throw new Error("unreadable");
  }
  if ((photo.size ?? 0) > MAX_PHOTO_BYTES) throw new Error("too-large");
  return photo;
}

export const PHOTO_ERROR: Record<string, string> = {
  unreadable: "تعذّرت قراءة الصورة. جرّب صورة أخرى.",
  "too-large": "حجم الصورة أكبر من 5 م.ب.",
};
