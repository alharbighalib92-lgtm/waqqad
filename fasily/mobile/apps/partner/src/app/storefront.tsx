import { useCallback, useEffect, useState } from "react";
import { Image, Pressable, View } from "react-native";
import { Redirect } from "expo-router";
import Animated, { FadeIn, FadeOut, LinearTransition, useReducedMotion } from "react-native-reanimated";
import { Button, Card, Field, Icon, Notice, Screen, Segmented, T, color, radius } from "@fasily/ui";
import { api, appendFile, dayText, mediaUrl, offerLine, useSession, type OfferScope, type StoreOffer, type PickedFile, type StoreFront, type StoreMedia, type StoreOfferInput } from "@fasily/api";
import { maskDate } from "@fasily/applicant";
import { TopBar } from "../components/TopBar";
import { pickPhoto, PHOTO_ERROR } from "../photos";

/** What the owner is told about a saved offer, computed by the server from Riyadh dates and the visible fabrics. */
function offerStatus(o: StoreOffer): { badge: string; note: string | null; saved: string } {
  switch (o.state) {
    case "live":
      return { badge: "يظهر للعملاء", note: null, saved: "حُفظ العرض ويظهر للعملاء الآن." };
    case "scheduled":
      return { badge: `يبدأ ${dayText(o.startsOn)}`, note: `يظهر للعملاء من ${dayText(o.startsOn)}.`, saved: `حُفظ العرض ويبدأ ${dayText(o.startsOn)}.` };
    case "unseen":
      return {
        badge: "لا يظهر",
        note: "لا يظهر للعملاء لأن متجرك ليس فيه قماش ظاهر يشمله العرض. أضف قماشاً بصورة وفعّله، أو غيّر «يشمل».",
        saved: "حُفظ العرض، لكنه لا يظهر للعملاء: لا قماش ظاهر يشمله.",
      };
    case "ended":
      return { badge: "انتهى", note: "انتهى العرض ولا يظهر للعملاء. غيّر التاريخين واحفظ لتشغيله من جديد.", saved: "حُفظ العرض." };
  }
}

type Msg = { tone: "error" | "success" | "info"; text: string } | null;
type Section = "look" | "contact" | "offer";
const MAX_GALLERY = 8;
const SCOPES: { value: OfferScope; label: string }[] = [
  { value: "all", label: "كل الأقمشة" },
  { value: "summer", label: "الصيفية" },
  { value: "winter", label: "الشتوية" },
];
/** Today in Riyadh (UTC+3, no daylight saving). */
const riyadhToday = (offsetDays = 0) => new Date(Date.now() + 3 * 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

/** The partner's own store front: how the store looks and reads in the customer app. */
export default function Storefront() {
  const { token, ready } = useSession();
  const reduced = useReducedMotion();
  const [front, setFront] = useState<StoreFront | null>(null);
  const [msg, setMsg] = useState<Record<Section, Msg>>({ look: null, contact: null, offer: null });
  const [busy, setBusy] = useState<string | null>(null);
  const [contact, setContact] = useState({ contactPhone: "", whatsapp: "", district: "", hours: "" });
  const [contactErr, setContactErr] = useState<Record<string, string>>({});
  const [offer, setOffer] = useState<StoreOfferInput>({ title: "", percent: "", scope: "all", startsOn: riyadhToday(), endsOn: riyadhToday(14) });
  const [offerErr, setOfferErr] = useState<Record<string, string>>({});

  const say = (s: Section, m: Msg) => setMsg((x) => ({ ...x, [s]: m }));
  const load = useCallback(async () => {
    if (!token) return;
    const r = await api.store(token).front();
    if (!r.ok) return say("look", { tone: "error", text: r.error });
    setFront(r.data);
    const p = r.data.profile;
    setContact({ contactPhone: p.contactPhone ?? "", whatsapp: p.whatsapp ?? "", district: p.district ?? "", hours: p.hours ?? "" });
    if (r.data.offer) setOffer({ ...r.data.offer, percent: String(r.data.offer.percent) });
  }, [token]);
  useEffect(() => {
    load();
  }, [load]);

  if (ready && !token) return <Redirect href="/" />;
  const store = token ? api.store(token) : null;
  const media = front?.media ?? [];
  const banner = media.find((m) => m.kind === "banner");
  const logo = media.find((m) => m.kind === "logo");
  const gallery = media.filter((m) => m.kind === "gallery");
  const setMedia = (m: StoreMedia[]) => setFront((f) => (f ? { ...f, media: m } : f));

  const upload = async (kind: StoreMedia["kind"]) => {
    if (!store) return;
    say("look", null);
    let photo: PickedFile | null;
    try {
      photo = await pickPhoto(kind === "logo" ? 600 : 1800);
    } catch (e) {
      return say("look", { tone: "error", text: PHOTO_ERROR[(e as Error).message] ?? PHOTO_ERROR.unreadable });
    }
    if (!photo) return;
    const fd = new FormData();
    appendFile(fd, "file", photo);
    setBusy(kind);
    const r = await store.addFrontMedia(kind, fd);
    setBusy(null);
    if (!r.ok) return say("look", { tone: "error", text: r.error });
    setMedia(r.data.media);
  };
  const remove = async (id: string) => {
    if (!store || busy) return;
    setBusy(id);
    const r = await store.removeFrontMedia(id);
    setBusy(null);
    if (!r.ok) return say("look", { tone: "error", text: r.error });
    setMedia(r.data.media);
  };
  const saveContact = async () => {
    if (!store) return;
    setBusy("contact");
    setContactErr({});
    const r = await store.saveFrontProfile(contact);
    setBusy(null);
    if (!r.ok) {
      setContactErr(r.errors ?? {});
      return say("contact", { tone: "error", text: r.error });
    }
    const p = r.data.profile;
    setContact({ contactPhone: p.contactPhone ?? "", whatsapp: p.whatsapp ?? "", district: p.district ?? "", hours: p.hours ?? "" });
    say("contact", { tone: "success", text: "حُفظت معلومات التواصل." });
  };
  const saveOffer = async () => {
    if (!store) return;
    setBusy("offer");
    setOfferErr({});
    const r = await store.setOffer(offer);
    setBusy(null);
    if (!r.ok) {
      setOfferErr(r.errors ?? {});
      return say("offer", { tone: "error", text: r.error });
    }
    setFront((f) => (f ? { ...f, offer: r.data.offer } : f));
    say("offer", { tone: r.data.offer.state === "unseen" ? "info" : "success", text: offerStatus(r.data.offer).saved });
  };
  const stopOffer = async () => {
    if (!store) return;
    setBusy("stop");
    const r = await store.clearOffer();
    setBusy(null);
    if (!r.ok) return say("offer", { tone: "error", text: r.error });
    setFront((f) => (f ? { ...f, offer: null } : f));
    setOffer({ title: "", percent: "", scope: "all", startsOn: riyadhToday(), endsOn: riyadhToday(14) });
    say("offer", { tone: "success", text: "أُوقف العرض." });
  };
  const pct = Number(offer.percent.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));

  return (
    <Screen>
      <TopBar title="واجهة المتجر" />
      <T variant="small">هكذا يظهر متجرك للعملاء: البنر والشعار وصور المحل، ومعلومات التواصل، والعروض.</T>

      {/* Banner with the logo on its edge, as the customer sees it. */}
      <View style={{ gap: 12 }}>
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={banner ? "تغيير البنر" : "إضافة بنر"}
            onPress={() => upload("banner")}
            style={({ pressed }) => ({ aspectRatio: 16 / 9, borderRadius: radius.card, overflow: "hidden", backgroundColor: color.linen, borderWidth: banner ? 0 : 1.5, borderStyle: "dashed", borderColor: color.chalk, alignItems: "center", justifyContent: "center", transform: [{ scale: pressed ? 0.99 : 1 }] })}
          >
            {banner ? (
              <Animated.Image key={banner.id} entering={reduced ? undefined : FadeIn.duration(400)} source={{ uri: mediaUrl(banner.url) }} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} resizeMode="cover" accessibilityLabel="بنر المتجر" />
            ) : (
              <View style={{ alignItems: "center", gap: 6 }}>
                <Icon name="upload" tone={color.thread} />
                <T variant="label" tone={color.thread}>{busy === "banner" ? "جارٍ الرفع" : "أضف بنر المتجر"}</T>
                <T variant="small">صورة عرضية لمحلك أو أقمشتك</T>
              </View>
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={logo ? "تغيير الشعار" : "إضافة شعار"}
            onPress={() => upload("logo")}
            style={{ position: "absolute", bottom: -34, right: 18, width: 84, height: 84, borderRadius: 42, borderWidth: 4, borderColor: color.paper, backgroundColor: logo ? color.paper : color.ink, overflow: "hidden", alignItems: "center", justifyContent: "center" }}
          >
            {logo ? (
              <Image source={{ uri: mediaUrl(logo.url) }} style={{ width: 84, height: 84 }} accessibilityLabel="شعار المتجر" />
            ) : (
              <T variant="small" tone={color.paper}>{busy === "logo" ? "…" : "الشعار"}</T>
            )}
          </Pressable>
        </View>
        <View style={{ flexDirection: "row", gap: 10, justifyContent: "flex-end", marginTop: 4 }}>
          {banner ? <Button label="حذف البنر" size="sm" variant="ghost" onPress={() => remove(banner.id)} /> : null}
          {logo ? <Button label="حذف الشعار" size="sm" variant="ghost" onPress={() => remove(logo.id)} /> : null}
        </View>
        <T variant="small" style={{ marginTop: 4 }}>اضغط على البنر أو الشعار لتغييره. JPG أو PNG، وتُصغَّر الصورة تلقائياً.</T>
      </View>

      <Card tone="outline" style={{ gap: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
          <T variant="head">صور المحل</T>
          <T variant="small">{gallery.length} من {MAX_GALLERY}</T>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {gallery.map((g) => (
            <Animated.View key={g.id} entering={reduced ? undefined : FadeIn} exiting={reduced ? undefined : FadeOut} layout={reduced ? undefined : LinearTransition} style={{ width: 96, height: 96 }}>
              <Image source={{ uri: mediaUrl(g.url) }} style={{ width: 96, height: 96, borderRadius: 16, backgroundColor: color.linen }} accessibilityLabel="صورة من المعرض" />
              <Pressable accessibilityRole="button" accessibilityLabel="حذف صورة المعرض" hitSlop={6} onPress={() => remove(g.id)} style={{ position: "absolute", top: 6, left: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: color.ink, alignItems: "center", justifyContent: "center" }}>
                <T variant="label" tone={color.paper} style={{ lineHeight: 18 }}>×</T>
              </Pressable>
            </Animated.View>
          ))}
          {gallery.length < MAX_GALLERY ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="إضافة صورة للمعرض"
              onPress={() => upload("gallery")}
              style={({ pressed }) => ({ width: 96, height: 96, borderRadius: 16, borderWidth: 1.5, borderStyle: "dashed", borderColor: color.chalk, alignItems: "center", justifyContent: "center", transform: [{ scale: pressed ? 0.96 : 1 }] })}
            >
              <Icon name="upload" size={20} tone={busy === "gallery" ? color.chalk : color.ink} />
            </Pressable>
          ) : null}
        </View>
        {msg.look ? <Notice tone={msg.look.tone}>{msg.look.text}</Notice> : null}
      </Card>

      <Card tone="outline" style={{ gap: 14 }}>
        <T variant="head">التواصل</T>
        <T variant="small">تظهر للعملاء في صفحة متجرك. رقم حسابك لا يظهر لأحد.</T>
        <Field label="رقم التواصل" value={contact.contactPhone} onChangeText={(v) => setContact((c) => ({ ...c, contactPhone: v }))} error={contactErr.contactPhone} keyboardType="phone-pad" placeholder="05XXXXXXXX أو 9200XXXXX" ltr />
        <Field label="واتساب" value={contact.whatsapp} onChangeText={(v) => setContact((c) => ({ ...c, whatsapp: v }))} error={contactErr.whatsapp} keyboardType="phone-pad" placeholder="05XXXXXXXX" ltr />
        <View style={{ flexDirection: "row", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Field label="الحي" value={contact.district} onChangeText={(v) => setContact((c) => ({ ...c, district: v }))} error={contactErr.district} maxLength={40} placeholder="حي الملقا" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="ساعات العمل" value={contact.hours} onChangeText={(v) => setContact((c) => ({ ...c, hours: v }))} error={contactErr.hours} maxLength={60} placeholder="4 م – 11 م" />
          </View>
        </View>
        {msg.contact ? <Notice tone={msg.contact.tone}>{msg.contact.text}</Notice> : null}
        <Button label="حفظ معلومات التواصل" block loading={busy === "contact"} onPress={saveContact} />
      </Card>

      <Card tone="ink" style={{ gap: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <T variant="head" tone={color.paper}>العرض</T>
          {front?.offer ? (
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 3,
                borderRadius: radius.pill,
                backgroundColor: front.offer.state === "live" ? color.paper : "transparent",
                borderWidth: front.offer.state === "live" ? 0 : 1,
                borderColor: color.chalk,
              }}
            >
              <T variant="small" tone={front.offer.state === "live" ? color.ink : color.paper}>{offerStatus(front.offer).badge}</T>
            </View>
          ) : null}
        </View>
        {front?.offer && offerStatus(front.offer).note ? (
          <T variant="small" tone={color.paper}>{offerStatus(front.offer).note}</T>
        ) : null}
        <T variant="small" tone={color.chalk}>عرض واحد في الوقت نفسه، يظهر للعملاء بين تاريخيه، ويُحسب السعر بعد الخصم تلقائياً.</T>
        <View style={{ backgroundColor: color.paper, borderRadius: 18, padding: 14, gap: 12 }}>
          <Field label="عنوان العرض" value={offer.title} onChangeText={(v) => setOffer((o) => ({ ...o, title: v }))} error={offerErr.title} maxLength={40} placeholder="تخفيضات الصيف" />
          <Field label="نسبة الخصم %" value={offer.percent} onChangeText={(v) => setOffer((o) => ({ ...o, percent: v }))} error={offerErr.percent} keyboardType="number-pad" placeholder="20" maxLength={2} ltr />
          <View style={{ gap: 8 }}>
            <T variant="label">يشمل</T>
            <Segmented options={SCOPES} value={offer.scope} onChange={(v) => setOffer((o) => ({ ...o, scope: v }))} />
          </View>
          <View style={{ flexDirection: "row", gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Field label="يبدأ في" value={offer.startsOn} onChangeText={(v) => setOffer((o) => ({ ...o, startsOn: maskDate(v) }))} error={offerErr.startsOn} keyboardType="number-pad" placeholder="YYYY-MM-DD" ltr />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="ينتهي في" value={offer.endsOn} onChangeText={(v) => setOffer((o) => ({ ...o, endsOn: maskDate(v) }))} error={offerErr.endsOn} keyboardType="number-pad" placeholder="YYYY-MM-DD" ltr />
            </View>
          </View>
          {pct >= 1 && pct <= 70 && offer.endsOn.length === 10 ? (
            <Animated.View entering={reduced ? undefined : FadeIn} style={{ backgroundColor: color.linen, borderRadius: 12, padding: 12 }}>
              <T variant="small" tone={color.ink}>سيظهر للعميل هكذا: {offerLine({ percent: pct, scope: offer.scope, endsOn: offer.endsOn })}</T>
            </Animated.View>
          ) : null}
          {msg.offer ? <Notice tone={msg.offer.tone}>{msg.offer.text}</Notice> : null}
          <Button label="حفظ العرض" block loading={busy === "offer"} onPress={saveOffer} />
          {front?.offer ? <Button label="إيقاف العرض" variant="danger" block loading={busy === "stop"} onPress={stopOffer} /> : null}
        </View>
      </Card>
    </Screen>
  );
}
