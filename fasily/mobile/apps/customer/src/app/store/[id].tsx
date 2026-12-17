import { useCallback, useEffect, useMemo, useState } from "react";
import { Image, Modal, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeInDown, LinearTransition, SlideInDown, useReducedMotion } from "react-native-reanimated";
import { Button, Chip, Icon, Notice, OptionIcon, T, color, radius } from "@fasily/ui";
import { api, formatSar, mediaUrl, PART_LABEL, SEASON_LABEL, type Fabric, type OptionPart, type PublicStorePage } from "@fasily/api";

type Filter = "any" | "summer" | "winter";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "any", label: "الكل" },
  { value: "summer", label: "صيفي" },
  { value: "winter", label: "شتوي" },
];
const PARTS: OptionPart[] = ["collar", "chest", "pocket", "sleeve"];
const extraText = (h: number) => (h ? `إضافة ${formatSar(h)}` : "بدون إضافة");

function BackButton({ inverse }: { inverse?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="رجوع"
      hitSlop={10}
      onPress={() => (router.canGoBack() ? router.back() : router.replace("/stores"))}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: inverse ? color.inkSoft : color.linen, alignItems: "center", justifyContent: "center" }}
    >
      <Icon name="back" size={20} tone={inverse ? color.paper : color.ink} />
    </Pressable>
  );
}

function FabricCard({ f, i, onOpen }: { f: Fabric; i: number; onOpen: () => void }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View entering={reduced ? undefined : FadeInDown.delay(i * 60).duration(420)} layout={reduced ? undefined : LinearTransition} style={{ width: "48%" }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${f.name}، ${formatSar(f.price)}`} onPress={onOpen} style={({ pressed }) => ({ gap: 8, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
        <View style={{ aspectRatio: 4 / 5, borderRadius: radius.card, overflow: "hidden", backgroundColor: color.linen }}>
          {f.photos[0] ? <Image source={{ uri: mediaUrl(f.photos[0].url) }} style={{ width: "100%", height: "100%" }} resizeMode="cover" /> : null}
          <View style={{ position: "absolute", bottom: 10, right: 10, paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: color.paper }}>
            <T variant="small" tone={color.ink}>{SEASON_LABEL[f.season]}</T>
          </View>
        </View>
        <View style={{ paddingHorizontal: 4 }}>
          <T variant="label" numberOfLines={1}>{f.name}</T>
          <T variant="small" numberOfLines={1}>{[f.color, f.material].filter(Boolean).join("، ")}</T>
          <T variant="label" style={{ marginTop: 2 }}>{formatSar(f.price)}</T>
        </View>
      </Pressable>
    </Animated.View>
  );
}

function FabricSheet({ f, hasOptions, onClose }: { f: Fabric; hasOptions: boolean; onClose: () => void }) {
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const w = Math.min(width, 560);
  const [page, setPage] = useState(0);
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <Animated.View entering={reduced ? undefined : FadeIn.duration(200)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end", alignItems: "center", direction: "rtl" }}>
        <Pressable accessibilityLabel="إغلاق" onPress={onClose} style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} />
        <Animated.View entering={reduced ? undefined : SlideInDown.springify().damping(20)} style={{ width: w, maxHeight: height * 0.9, backgroundColor: color.paper, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden" }}>
          <ScrollView contentContainerStyle={{ paddingBottom: 28 }}>
            <View>
              <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={(e) => setPage(Math.round(Math.abs(e.nativeEvent.contentOffset.x) / w))} onScroll={(e) => setPage(Math.round(Math.abs(e.nativeEvent.contentOffset.x) / w))} scrollEventThrottle={32}>
                {f.photos.map((p) => (
                  <Image key={p.id} source={{ uri: mediaUrl(p.url) }} style={{ width: w, height: w * 0.9, backgroundColor: color.linen }} resizeMode="cover" accessibilityLabel={`صورة ${f.name}`} />
                ))}
              </ScrollView>
              {f.photos.length > 1 ? (
                <View style={{ position: "absolute", bottom: 12, alignSelf: "center", flexDirection: "row", gap: 6 }}>
                  {f.photos.map((p, i) => (
                    <View key={p.id} style={{ width: i === page ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === page ? color.paper : "rgba(255,255,255,0.55)" }} />
                  ))}
                </View>
              ) : null}
              <Pressable accessibilityRole="button" accessibilityLabel="إغلاق" onPress={onClose} hitSlop={8} style={{ position: "absolute", top: 14, left: 14, width: 36, height: 36, borderRadius: 18, backgroundColor: color.paper, alignItems: "center", justifyContent: "center" }}>
                <T variant="head" style={{ lineHeight: 24 }}>×</T>
              </Pressable>
            </View>
            <View style={{ padding: 22, gap: 14 }}>
              <View style={{ gap: 2 }}>
                <T variant="title">{f.name}</T>
                <T variant="small">{[SEASON_LABEL[f.season], f.color, f.material].filter(Boolean).join("، ")}</T>
              </View>
              <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingVertical: 14, borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.seam }}>
                <T variant="label">سعر الثوب مع التفصيل</T>
                <T variant="title">{formatSar(f.price)}</T>
              </View>
              {hasOptions ? <T variant="small">خيارات التفصيل ذات الإضافة تُضاف إلى هذا السعر.</T> : null}
              <Notice>الطلب يفتح قريباً. يمكنك الآن تصفّح الأقمشة والأسعار.</Notice>
              <Button label="الطلب يفتح قريباً" block disabled />
            </View>
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

/** Public store page: an approved store's visible fabrics and the tailoring options it offers. */
export default function StorePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const reduced = useReducedMotion();
  const [page, setPage] = useState<PublicStorePage | null>(null);
  const [error, setError] = useState<{ status: number; text: string } | null>(null);
  const [filter, setFilter] = useState<Filter>("any");
  const [open, setOpen] = useState<Fabric | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const r = await api.storePage(id);
    if (r.ok) setPage(r.data);
    else setError({ status: r.status, text: r.error });
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const fabrics = useMemo(() => (page?.fabrics ?? []).filter((f) => filter === "any" || f.season === filter || f.season === "all"), [page, filter]);

  if (error) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: color.paper }}>
        <View style={{ padding: 24, gap: 16, maxWidth: 560, width: "100%", alignSelf: "center" }}>
          <BackButton />
          {error.status === 404 ? (
            <View style={{ alignItems: "center", gap: 8, paddingVertical: 40 }}>
              <Icon name="store" size={34} tone={color.chalk} />
              <T variant="head" center>هذا المتجر غير متاح</T>
              <T variant="small" center>ربما أُغلق أو لم يُعتمد بعد. تصفّح المتاجر المعتمدة الأخرى.</T>
              <Button label="المتاجر" variant="secondary" onPress={() => router.replace("/stores")} />
            </View>
          ) : (
            <>
              <Notice tone="error">{error.text}</Notice>
              <Button label="إعادة المحاولة" variant="secondary" onPress={load} />
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: color.paper }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <SafeAreaView edges={["top"]} style={{ backgroundColor: color.ink }}>
          <View style={{ padding: 24, paddingBottom: 30, gap: 18, maxWidth: 560, width: "100%", alignSelf: "center" }}>
            <BackButton inverse />
            {page ? (
              <Animated.View entering={reduced ? undefined : FadeInDown.duration(420)} style={{ gap: 8 }}>
                <View style={{ width: 56, height: 56, borderRadius: 28, borderWidth: 1.5, borderColor: color.paper, alignItems: "center", justifyContent: "center" }}>
                  <T variant="title" tone={color.paper} style={{ lineHeight: 34 }}>{page.store.tradeName.trim().charAt(0)}</T>
                </View>
                <T variant="display" tone={color.paper}>{page.store.tradeName}</T>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Icon name="pin" size={15} tone={color.chalk} />
                  <T variant="small" tone={color.chalk}>{page.store.city}</T>
                </View>
                {page.store.description ? <T tone={color.seam}>{page.store.description}</T> : null}
              </Animated.View>
            ) : (
              <View style={{ height: 150 }} />
            )}
          </View>
        </SafeAreaView>

        <View style={{ padding: 24, gap: 18, maxWidth: 560, width: "100%", alignSelf: "center" }}>
          <View style={{ gap: 4 }}>
            <T variant="title">الأقمشة</T>
            <T variant="small">السعر يشمل القماش والتفصيل.</T>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {FILTERS.map((x) => (
              <Chip key={x.value} label={x.label} active={filter === x.value} onPress={() => setFilter(x.value)} />
            ))}
          </View>
          {page === null ? (
            <View style={{ flexDirection: "row", gap: 12 }}>
              {[0, 1].map((k) => (
                <View key={k} style={{ flex: 1, aspectRatio: 4 / 5, borderRadius: radius.card, backgroundColor: color.linen }} />
              ))}
            </View>
          ) : fabrics.length === 0 ? (
            <View style={{ borderRadius: radius.card, borderWidth: 1.5, borderStyle: "dashed", borderColor: color.seam, padding: 24, alignItems: "center", gap: 6 }}>
              <T variant="head" center>{page.fabrics.length ? "لا أقمشة لهذا الموسم" : "لم يضف المتجر أقمشة بعد"}</T>
              <T variant="small" center>{page.fabrics.length ? "جرّب موسماً آخر أو اختر الكل." : "عُد لاحقاً، أو تصفّح متجراً آخر."}</T>
            </View>
          ) : (
            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 18 }}>
              {fabrics.map((f, i) => (
                <FabricCard key={f.id} f={f} i={i} onOpen={() => setOpen(f)} />
              ))}
            </View>
          )}

          {page && page.options.length ? (
            <View style={{ gap: 14, marginTop: 10, paddingTop: 20, borderTopWidth: 1, borderTopColor: color.seam }}>
              <View style={{ gap: 4 }}>
                <T variant="title">خيارات التفصيل</T>
                <T variant="small">ما يقدّمه هذا المتجر، وما يُضاف إلى سعر الثوب إن وُجد.</T>
              </View>
              {PARTS.map((part) => {
                const list = page.options.filter((o) => o.part === part);
                if (!list.length) return null;
                return (
                  <View key={part} style={{ gap: 8 }}>
                    <T variant="label" tone={color.thread}>{PART_LABEL[part]}</T>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                      {list.map((o) => (
                        <View key={o.code} style={{ width: 112, alignItems: "center", gap: 4, paddingVertical: 12, paddingHorizontal: 6, borderRadius: 18, backgroundColor: color.linen }}>
                          <OptionIcon code={o.code} size={52} />
                          <T variant="small" tone={color.ink} center numberOfLines={2}>{o.name}</T>
                          <T variant="small" center>{extraText(o.extra)}</T>
                        </View>
                      ))}
                    </ScrollView>
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      </ScrollView>
      {open ? <FabricSheet f={open} hasOptions={!!page?.options.some((o) => o.extra > 0)} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}
