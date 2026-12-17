import { useCallback, useState } from "react";
import { Image, Pressable, View } from "react-native";
import { Redirect, router, useFocusEffect } from "expo-router";
import Animated, { FadeInDown, useReducedMotion } from "react-native-reanimated";
import { Button, Icon, Notice, Screen, T, color, radius } from "@fasily/ui";
import { api, formatSar, mediaUrl, SEASON_LABEL, useSession, type Fabric } from "@fasily/api";
import { TopBar } from "../../components/TopBar";

function FabricRow({ f, i }: { f: Fabric; i: number }) {
  const reduced = useReducedMotion();
  const photo = f.photos[0];
  return (
    <Animated.View entering={reduced ? undefined : FadeInDown.delay(i * 60).duration(380)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`تعديل ${f.name}`}
        onPress={() => router.push(`/catalog/fabric/${f.id}`)}
        style={({ pressed }) => ({ flexDirection: "row", gap: 14, padding: 12, borderRadius: radius.card, borderWidth: 1, borderColor: color.seam, backgroundColor: color.paper, transform: [{ scale: pressed ? 0.985 : 1 }] })}
      >
        <View style={{ width: 76, height: 76, borderRadius: 16, backgroundColor: color.linen, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
          {photo ? <Image source={{ uri: mediaUrl(photo.url) }} style={{ width: 76, height: 76 }} accessibilityIgnoresInvertColors /> : <Icon name="scissors" tone={color.chalk} />}
        </View>
        <View style={{ flex: 1, justifyContent: "center", gap: 2 }}>
          <T variant="label" numberOfLines={1}>
            {f.name}
          </T>
          <T variant="small">{SEASON_LABEL[f.season]}</T>
          <T variant="label">{formatSar(f.price)}</T>
        </View>
        <View style={{ justifyContent: "center" }}>
          <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: f.active ? color.ink : color.linen }}>
            <T variant="small" tone={f.active ? color.paper : color.thread}>
              {f.active ? "متاح" : "مخفي"}
            </T>
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

export default function Catalog() {
  const { token, ready } = useSession();
  const [fabrics, setFabrics] = useState<Fabric[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      api.store(token).catalog().then((r) => {
        if (r.ok) setFabrics(r.data.fabrics);
        else setError(r.error);
      });
    }, [token]),
  );
  if (ready && !token) return <Redirect href="/" />;
  return (
    <Screen>
      <TopBar title="الأقمشة" />
      <T variant="small">سعر القماش هو سعر الثوب كاملاً شاملاً التفصيل. لا يظهر القماش للعملاء حتى تفعّله وتضيف له صورة.</T>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button label="إضافة قماش" block onPress={() => router.push("/catalog/fabric/new")} testID="add-fabric" />
      {fabrics === null && !error ? (
        <View style={{ gap: 10 }}>
          {[0, 1, 2].map((k) => (
            <View key={k} style={{ height: 100, borderRadius: radius.card, backgroundColor: color.linen }} />
          ))}
        </View>
      ) : null}
      {fabrics && fabrics.length === 0 ? (
        <View style={{ alignItems: "center", gap: 8, paddingVertical: 40 }}>
          <Icon name="scissors" size={36} tone={color.chalk} />
          <T variant="head">لا توجد أقمشة بعد</T>
          <T variant="small" center>
            أضف أول قماش بسعره وصوره، ثم فعّله ليراه العملاء في صفحة متجرك.
          </T>
        </View>
      ) : null}
      <View style={{ gap: 10 }}>{fabrics?.map((f, i) => <FabricRow key={f.id} f={f} i={i} />)}</View>
    </Screen>
  );
}
