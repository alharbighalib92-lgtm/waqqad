import { useCallback, useEffect, useState } from "react";
import { Image, Platform, Pressable, View } from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import Animated, { FadeIn, FadeOut, LinearTransition, useReducedMotion } from "react-native-reanimated";
import { Button, Card, Field, Icon, Notice, Screen, Segmented, T, color, radius } from "@fasily/ui";
import { api, appendFile, mediaUrl, riyalsText, useSession, type Fabric, type FabricInput, type PickedFile, type Season } from "@fasily/api";
import { TopBar } from "../../../components/TopBar";
import { Toggle } from "../../../components/Toggle";

const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
// Long edge of the uploaded photo: sharp on a phone, a few hundred KB instead of a full camera file.
const MAX_EDGE = 1800;

/** Re-encodes the chosen photo as an upright JPEG no larger than MAX_EDGE, so camera photos fit the limit. */
async function preparePhoto(a: ImagePicker.ImagePickerAsset): Promise<PickedFile> {
  const ctx = ImageManipulator.manipulate(a.uri);
  if (Math.max(a.width, a.height) > MAX_EDGE) ctx.resize(a.width >= a.height ? { width: MAX_EDGE } : { height: MAX_EDGE });
  const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.82 });
  if (Platform.OS !== "web") return { uri: out.uri, name: "photo.jpg", mimeType: "image/jpeg" };
  const blob = await (await fetch(out.uri)).blob();
  return { uri: out.uri, name: "photo.jpg", mimeType: "image/jpeg", size: blob.size, file: new File([blob], "photo.jpg", { type: "image/jpeg" }) };
}
const SEASONS: { value: Season; label: string }[] = [
  { value: "summer", label: "صيفي" },
  { value: "winter", label: "شتوي" },
  { value: "all", label: "لكل المواسم" },
];
const EMPTY: FabricInput = { name: "", season: "summer", color: "", material: "", price: "" };
type Msg = { tone: "error" | "success"; text: string } | null;

export default function FabricEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const { token, ready } = useSession();
  const reduced = useReducedMotion();
  const [fabric, setFabric] = useState<Fabric | null>(null);
  const [form, setForm] = useState<FabricInput>(EMPTY);
  const [active, setActive] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState<null | "save" | "photo" | "delete">(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [missing, setMissing] = useState(false);

  const load = useCallback(
    (f: Fabric) => {
      setFabric(f);
      setForm({ name: f.name, season: f.season, color: f.color, material: f.material, price: riyalsText(f.price) });
      setActive(f.active);
    },
    [],
  );

  useEffect(() => {
    if (!token || isNew) return;
    api.store(token).catalog().then((r) => {
      if (!r.ok) return setMsg({ tone: "error", text: r.error });
      const f = r.data.fabrics.find((x) => x.id === id);
      if (f) load(f);
      else setMissing(true);
    });
  }, [token, id, isNew, load]);

  if (ready && !token) return <Redirect href="/" />;
  if (missing) return <Redirect href="/catalog" />;
  const store = token ? api.store(token) : null;
  const set = (k: keyof FabricInput) => (v: string) => setForm((s) => ({ ...s, [k]: v }));

  const save = async () => {
    if (!store) return;
    setBusy("save");
    setMsg(null);
    setErrors({});
    const r = isNew ? await store.createFabric(form) : await store.updateFabric(id, { ...form, active });
    setBusy(null);
    if (!r.ok) {
      setErrors(r.errors ?? {});
      return setMsg({ tone: "error", text: r.error });
    }
    if (isNew) return router.replace(`/catalog/fabric/${r.data.fabric.id}`);
    load(r.data.fabric);
    setMsg({ tone: "success", text: "حُفظ القماش." });
  };

  const addPhoto = async () => {
    if (!store || !fabric) return;
    setMsg(null);
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 1, // compressed once, in preparePhoto
      // iOS hands HEIC photos over as JPEG in this mode; preparePhoto re-encodes everything as JPEG anyway.
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (res.canceled || !res.assets[0]) return;
    setBusy("photo");
    let photo: PickedFile;
    try {
      photo = await preparePhoto(res.assets[0]);
    } catch {
      setBusy(null);
      return setMsg({ tone: "error", text: "تعذّرت قراءة الصورة. جرّب صورة أخرى." });
    }
    if ((photo.size ?? 0) > MAX_PHOTO_BYTES) {
      setBusy(null);
      return setMsg({ tone: "error", text: "حجم الصورة أكبر من 5 م.ب." });
    }
    const fd = new FormData();
    appendFile(fd, "file", photo);
    const r = await store.addPhoto(fabric.id, fd);
    setBusy(null);
    if (!r.ok) return setMsg({ tone: "error", text: r.error });
    setFabric(r.data.fabric);
  };

  const removePhoto = async (photoId: string) => {
    if (!store || !fabric) return;
    setMsg(null);
    const r = await store.removePhoto(fabric.id, photoId);
    if (!r.ok) return setMsg({ tone: "error", text: r.error });
    setFabric(r.data.fabric);
  };

  const remove = async () => {
    if (!store || !fabric) return;
    setBusy("delete");
    const r = await store.deleteFabric(fabric.id);
    setBusy(null);
    if (!r.ok) return setMsg({ tone: "error", text: r.error });
    router.replace("/catalog");
  };

  const photos = fabric?.photos ?? [];
  return (
    <Screen>
      <TopBar title={isNew ? "قماش جديد" : form.name || "تعديل القماش"} />
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}

      <View style={{ gap: 14 }}>
        <Field label="اسم القماش" value={form.name} onChangeText={set("name")} error={errors.name} placeholder="مثال: ياباني ناعم" maxLength={60} testID="fabric-name" />
        <View style={{ gap: 8 }}>
          <T variant="label">الموسم</T>
          <Segmented options={SEASONS} value={form.season} onChange={(v) => setForm((s) => ({ ...s, season: v }))} />
        </View>
        <View style={{ flexDirection: "row", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Field label="اللون" value={form.color} onChangeText={set("color")} error={errors.color} placeholder="أبيض" maxLength={30} testID="fabric-color" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="نوع القماش" value={form.material} onChangeText={set("material")} error={errors.material} placeholder="قطن" maxLength={40} testID="fabric-material" />
          </View>
        </View>
        <Field
          label="السعر (ريال)"
          hint="سعر الثوب كاملاً شاملاً التفصيل. الإضافات تُحدَّد في خيارات التفصيل."
          value={form.price}
          onChangeText={set("price")}
          error={errors.price}
          keyboardType="decimal-pad"
          placeholder="250"
          ltr
          testID="fabric-price"
        />
      </View>

      {isNew ? (
        <T variant="small">بعد الحفظ تضيف صور القماش ثم تُظهره للعملاء.</T>
      ) : (
        <Card tone="outline" style={{ gap: 14 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
            <T variant="head">الصور</T>
            <T variant="small">
              {photos.length} من {MAX_PHOTOS}
            </T>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {photos.map((p) => (
              <Animated.View key={p.id} entering={reduced ? undefined : FadeIn} exiting={reduced ? undefined : FadeOut} layout={reduced ? undefined : LinearTransition} style={{ width: 104, height: 104 }}>
                <Image source={{ uri: mediaUrl(p.url) }} style={{ width: 104, height: 104, borderRadius: 16, backgroundColor: color.linen }} accessibilityLabel="صورة القماش" />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="حذف الصورة"
                  hitSlop={6}
                  onPress={() => removePhoto(p.id)}
                  style={{ position: "absolute", top: 6, left: 6, width: 28, height: 28, borderRadius: 14, backgroundColor: color.ink, alignItems: "center", justifyContent: "center" }}
                >
                  <T variant="label" tone={color.paper} style={{ lineHeight: 18 }}>
                    ×
                  </T>
                </Pressable>
              </Animated.View>
            ))}
            {photos.length < MAX_PHOTOS ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="إضافة صورة"
                onPress={addPhoto}
                disabled={busy === "photo"}
                testID="add-photo"
                style={({ pressed }) => ({ width: 104, height: 104, borderRadius: 16, borderWidth: 1.5, borderStyle: "dashed", borderColor: color.chalk, alignItems: "center", justifyContent: "center", gap: 4, transform: [{ scale: pressed ? 0.96 : 1 }] })}
              >
                <Icon name="upload" size={22} tone={busy === "photo" ? color.chalk : color.ink} />
                <T variant="small">{busy === "photo" ? "جارٍ الرفع" : "إضافة صورة"}</T>
              </Pressable>
            ) : null}
          </View>
          <T variant="small">JPG أو PNG، حتى 5 م.ب. تُزال بيانات الموقع والجهاز من الصورة قبل حفظها.</T>
        </Card>
      )}

      {!isNew ? (
        <Toggle
          label="ظاهر للعملاء"
          hint={photos.length ? "يظهر في صفحة متجرك بعد الحفظ." : "أضف صورة واحدة على الأقل أولاً."}
          value={active}
          onChange={setActive}
          disabled={!active && photos.length === 0}
        />
      ) : null}
      {errors.active ? <Notice tone="error">{errors.active}</Notice> : null}

      <Button label={isNew ? "حفظ ومتابعة" : "حفظ"} block loading={busy === "save"} onPress={save} testID="save-fabric" />

      {!isNew ? (
        <View style={{ gap: 10 }}>
          {confirmDelete ? (
            <Animated.View entering={reduced ? undefined : FadeIn} style={{ gap: 10 }}>
              <Notice tone="error">سيُحذف القماش وصوره نهائياً.</Notice>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Button label="تأكيد الحذف" variant="danger" loading={busy === "delete"} onPress={remove} style={{ flex: 1 }} />
                <Button label="إلغاء" variant="secondary" onPress={() => setConfirmDelete(false)} style={{ flex: 1 }} />
              </View>
            </Animated.View>
          ) : (
            <Button label="حذف القماش" variant="ghost" onPress={() => setConfirmDelete(true)} />
          )}
        </View>
      ) : null}
    </Screen>
  );
}
