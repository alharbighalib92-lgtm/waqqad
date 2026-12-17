import { useCallback, useEffect, useMemo, useState } from "react";
import { Image, Linking, Modal, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { Extrapolation, FadeIn, FadeInDown, interpolate, LinearTransition, SlideInDown, useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion, useSharedValue } from "react-native-reanimated";
import { Button, Chip, Icon, Notice, OptionIcon, T, color, radius } from "@fasily/ui";
import { api, formatSar, mediaUrl, offerLine, PART_LABEL, SEASON_LABEL, type Fabric, type OptionPart, type PublicStorePage } from "@fasily/api";

type SaleFabric = Fabric & { salePrice: number | null };
const HERO = 280;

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

/** Price, or the price after the store's offer with the old one struck through. */
function Price({ f, big }: { f: SaleFabric; big?: boolean }) {
  const v = big ? "title" : "label";
  if (f.salePrice === null) return <T variant={v}>{formatSar(f.price)}</T>;
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
      <T variant={v}>{formatSar(f.salePrice)}</T>
      <T variant="small" style={{ textDecorationLine: "line-through" }} accessibilityLabel={`بدلاً من ${formatSar(f.price)}`}>{formatSar(f.price)}</T>
    </View>
  );
}

function FabricCard({ f, i, onOpen }: { f: SaleFabric; i: number; onOpen: () => void }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View entering={reduced ? undefined : FadeInDown.delay(i * 60).duration(420)} layout={reduced ? undefined : LinearTransition} style={{ width: "48%" }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${f.name}، ${formatSar(f.salePrice ?? f.price)}`} onPress={onOpen} style={({ pressed }) => ({ gap: 8, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
        <View style={{ aspectRatio: 4 / 5, borderRadius: radius.card, overflow: "hidden", backgroundColor: color.linen }}>
          {f.photos[0] ? <Image source={{ uri: mediaUrl(f.photos[0].url) }} style={{ width: "100%", height: "100%" }} resizeMode="cover" /> : null}
          <View style={{ position: "absolute", bottom: 10, right: 10, paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: color.paper }}>
            <T variant="small" tone={color.ink}>{SEASON_LABEL[f.season]}</T>
          </View>
        </View>
        <View style={{ paddingHorizontal: 4 }}>
          <T variant="label" numberOfLines={1}>{f.name}</T>
          <T variant="small" numberOfLines={1}>{[f.color, f.material].filter(Boolean).join("، ")}</T>
          <View style={{ marginTop: 2 }}>
            <Price f={f} />
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

function FabricSheet({ f, hasOptions, offerTitle, onClose }: { f: SaleFabric; hasOptions: boolean; offerTitle: string | null; onClose: () => void }) {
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
                <View>
                  <T variant="label">سعر الثوب مع التفصيل</T>
                  {f.salePrice !== null && offerTitle ? <T variant="small">{offerTitle}</T> : null}
                </View>
                <Price f={f} big />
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

function ContactButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ flex: 1, height: 46, borderRadius: radius.pill, borderWidth: 1, borderColor: color.ink, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? color.linen : color.paper })}>
      <T variant="label">{label}</T>
    </Pressable>
  );
}

/** Public store page: an approved store's front (banner, logo, offer, contact, gallery), visible fabrics and options. */
export default function StorePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const reduced = useReducedMotion();
  const [page, setPage] = useState<PublicStorePage | null>(null);
  const [error, setError] = useState<{ status: number; text: string } | null>(null);
  const [filter, setFilter] = useState<Filter>("any");
  const [open, setOpen] = useState<SaleFabric | null>(null);
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    y.value = e.contentOffset.y;
  });
  // The banner drifts at half speed as the page scrolls and stretches when pulled down.
  const parallax = useAnimatedStyle(() =>
    reduced
      ? {}
      : {
          transform: [
            { translateY: interpolate(y.value, [-HERO, 0, HERO], [-HERO / 2, 0, HERO * 0.5], Extrapolation.CLAMP) },
            { scale: interpolate(y.value, [-HERO, 0], [2, 1], Extrapolation.CLAMP) },
          ],
        },
  );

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

  const s = page?.store;
  const contact = s?.contact;
  const hasContact = !!contact && !!(contact.phone || contact.whatsapp || contact.district || contact.hours);
  const wrap = { paddingHorizontal: 24, maxWidth: 560, width: "100%" as const, alignSelf: "center" as const };

  return (
    <View style={{ flex: 1, backgroundColor: color.paper }}>
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: 48 }}>
        <View style={{ height: s?.bannerUrl ? HERO : 170, backgroundColor: color.ink, overflow: "hidden" }}>
          {s?.bannerUrl ? (
            <>
              <Animated.Image source={{ uri: mediaUrl(s.bannerUrl) }} style={[{ position: "absolute", top: 0, left: 0, right: 0, height: HERO }, parallax]} resizeMode="cover" accessibilityLabel={`بنر ${s.tradeName}`} />
              <View style={{ position: "absolute", top: 0, left: 0, right: 0, height: 110, backgroundColor: "rgba(0,0,0,0.28)" }} />
            </>
          ) : null}
          <SafeAreaView edges={["top"]}>
            <View style={[wrap, { paddingTop: 16 }]}>
              <BackButton inverse />
            </View>
          </SafeAreaView>
        </View>

        <View style={[wrap, { marginTop: -46, gap: 10 }]}>
          {s ? (
            <Animated.View entering={reduced ? undefined : FadeInDown.duration(420)} style={{ gap: 10 }}>
              <View style={{ width: 92, height: 92, borderRadius: 46, borderWidth: 4, borderColor: color.paper, backgroundColor: color.ink, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
                {s.logoUrl ? (
                  <Image source={{ uri: mediaUrl(s.logoUrl) }} style={{ width: 92, height: 92 }} accessibilityLabel={`شعار ${s.tradeName}`} />
                ) : (
                  <T variant="title" tone={color.paper} style={{ lineHeight: 36 }}>{s.tradeName.trim().charAt(0)}</T>
                )}
              </View>
              <T variant="display">{s.tradeName}</T>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Icon name="pin" size={15} tone={color.thread} />
                <T variant="small">{[s.city, contact?.district].filter(Boolean).join("، ")}</T>
              </View>
              {s.description ? <T tone={color.thread}>{s.description}</T> : null}
            </Animated.View>
          ) : (
            <View style={{ height: 180 }} />
          )}

          {page?.offer ? (
            <Animated.View entering={reduced ? undefined : FadeInDown.delay(120).duration(420)} style={{ marginTop: 6, borderRadius: radius.card, backgroundColor: color.ink, padding: 18, flexDirection: "row", alignItems: "center", gap: 14 }}>
              <View style={{ width: 58, height: 58, borderRadius: 29, borderWidth: 1.5, borderColor: color.paper, alignItems: "center", justifyContent: "center" }}>
                <T variant="head" tone={color.paper}>{page.offer.percent}%</T>
              </View>
              <View style={{ flex: 1 }}>
                <T variant="head" tone={color.paper}>{page.offer.title}</T>
                <T variant="small" tone={color.chalk}>{offerLine(page.offer)}</T>
              </View>
            </Animated.View>
          ) : null}

          {hasContact ? (
            <View style={{ gap: 10, marginTop: 6 }}>
              {contact!.phone || contact!.whatsapp ? (
                <View style={{ flexDirection: "row", gap: 10 }}>
                  {contact!.phone ? <ContactButton label="اتصال" onPress={() => Linking.openURL(`tel:${contact!.phone}`)} /> : null}
                  {contact!.whatsapp ? <ContactButton label="واتساب" onPress={() => Linking.openURL(`https://wa.me/966${contact!.whatsapp!.slice(1)}`)} /> : null}
                </View>
              ) : null}
              {contact!.hours ? <T variant="small">ساعات العمل: {contact!.hours}</T> : null}
            </View>
          ) : null}
        </View>

        <View style={[wrap, { gap: 18, marginTop: 26 }]}>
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

          {s && s.gallery.length ? (
            <View style={{ gap: 12, marginTop: 10, paddingTop: 20, borderTopWidth: 1, borderTopColor: color.seam }}>
              <T variant="title">من المحل</T>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                {s.gallery.map((g, i) => (
                  <Image key={g} source={{ uri: mediaUrl(g) }} style={{ width: 220, height: 160, borderRadius: 18, backgroundColor: color.linen }} resizeMode="cover" accessibilityLabel={`صورة ${i + 1} من المحل`} />
                ))}
              </ScrollView>
            </View>
          ) : null}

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

          {page ? (
            <View style={{ gap: 8, marginTop: 10, paddingTop: 20, borderTopWidth: 1, borderTopColor: color.seam }}>
              <T variant="title">التقييمات</T>
              <T variant="small">لا تقييمات بعد. تظهر تقييمات العملاء هنا بعد أول طلب مكتمل.</T>
            </View>
          ) : null}
        </View>
      </Animated.ScrollView>
      {open ? <FabricSheet f={open} hasOptions={!!page?.options.some((o) => o.extra > 0)} offerTitle={page?.offer?.title ?? null} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}
