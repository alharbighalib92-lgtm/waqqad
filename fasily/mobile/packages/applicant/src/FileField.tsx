import { Pressable, View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import * as DocumentPicker from "expo-document-picker";
import { Icon, T, color, radius } from "@fasily/ui";
import { MAX_DOC_MB, type PickedFile } from "@fasily/api";
import { formatSize } from "./digits";

// Exactly what the server accepts (it checks the bytes too). iPhone HEIC photos must be exported as JPEG first.
const TYPES = ["application/pdf", "image/jpeg", "image/png"];

/** A stitched drop-zone: tap to choose a PDF or photo; once chosen, the seam closes and a tick pops in. */
export function FileField({ label, hint, optional, value, onChange, error }: { label: string; hint?: string; optional?: boolean; value: PickedFile | null; onChange: (f: PickedFile | null, error?: string) => void; error?: string }) {
  const pick = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: TYPES, copyToCacheDirectory: true, multiple: false });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    if (a.size && a.size > MAX_DOC_MB * 1024 * 1024) return onChange(null, `حجم الملف أكبر من ${MAX_DOC_MB} م.ب.`);
    onChange({ uri: a.uri, name: a.name, mimeType: a.mimeType, size: a.size, file: (a as { file?: File }).file });
  };
  const chosen = !!value;
  return (
    <View style={{ gap: 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={chosen ? `${label}: ${value.name}. اضغط للتغيير` : `اختر ملف ${label}`}
        onPress={pick}
        style={({ pressed }) => ({
          borderRadius: radius.card,
          borderWidth: 1.5,
          borderStyle: chosen ? "solid" : "dashed",
          borderColor: error ? color.alert : chosen ? color.ink : color.chalk,
          backgroundColor: chosen ? color.paper : color.linen,
          padding: 18,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        })}
      >
        <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: chosen ? color.ink : color.paper, alignItems: "center", justifyContent: "center" }}>
          {chosen ? (
            <Animated.View key={value.uri} entering={ZoomIn.springify().damping(11)}>
              <Icon name="check" tone={color.paper} strokeWidth={2.4} />
            </Animated.View>
          ) : (
            <Icon name="upload" tone={color.ink} />
          )}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="label">{label}{optional ? <T variant="small"> (اختياري)</T> : null}</T>
          <T variant="small" numberOfLines={1}>{chosen ? `${value.name}، ${formatSize(value.size)}` : "PDF أو صورة، حتى 10 م.ب"}</T>
        </View>
        <T variant="small" tone={color.ink}>{chosen ? "تغيير" : "اختيار"}</T>
      </Pressable>
      {error ? <T variant="small" tone={color.alert}>{error}</T> : hint ? <T variant="small">{hint}</T> : null}
    </View>
  );
}
