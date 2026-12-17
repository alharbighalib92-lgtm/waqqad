import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { Button, Icon, Notice, T, color, radius } from "@fasily/ui";
import { api, type Store } from "@fasily/api";

function Skeleton() {
  const o = useSharedValue(0.45);
  useEffect(() => {
    o.value = withRepeat(withTiming(1, { duration: 700 }), -1, true);
  }, [o]);
  const anim = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.View style={[{ gap: 14 }, anim]}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ height: 116, borderRadius: radius.card, backgroundColor: color.linen }} />
      ))}
    </Animated.View>
  );
}

/** Visitor-visible list of approved stores only (the server enforces it). */
export default function Stores() {
  const [stores, setStores] = useState<Store[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    const r = await api.stores();
    if (r.ok) {
      setStores(r.data.stores);
      setError(null);
    } else setError(r.error);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScrollView
        contentContainerStyle={{ padding: 24, gap: 18, maxWidth: 560, width: "100%", alignSelf: "center" }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} tintColor={color.ink} />}
      >
        <View style={{ gap: 4 }}>
          <T variant="title">المتاجر</T>
          <T variant="small">كل متجر هنا راجعنا سجله التجاري وحسابه البنكي قبل ظهوره.</T>
        </View>
        {error ? (
          <View style={{ gap: 12 }}>
            <Notice tone="error">{error}</Notice>
            <Button label="إعادة المحاولة" variant="secondary" onPress={load} />
          </View>
        ) : stores === null ? (
          <Skeleton />
        ) : stores.length === 0 ? (
          <Animated.View entering={FadeInDown.duration(400)} style={{ borderRadius: radius.card, borderWidth: 1.5, borderStyle: "dashed", borderColor: color.seam, padding: 28, alignItems: "center", gap: 8 }}>
            <Icon name="store" size={34} tone={color.chalk} />
            <T variant="head" center>لا توجد متاجر معتمدة بعد</T>
            <T variant="small" center>نراجع طلبات المتاجر الآن. اسحب للأسفل للتحديث.</T>
          </Animated.View>
        ) : (
          stores.map((s, i) => (
            <Animated.View key={s.id} entering={FadeInDown.delay(i * 70).duration(420)}>
             <Pressable
              accessibilityRole="link"
              accessibilityLabel={`متجر ${s.tradeName}`}
              onPress={() => router.push(`/store/${s.id}`)}
              style={({ pressed }) => ({ borderRadius: radius.card, borderWidth: 1, borderColor: pressed ? color.ink : color.seam, padding: 20, gap: 6, transform: [{ scale: pressed ? 0.985 : 1 }] })}
             >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: color.ink, alignItems: "center", justifyContent: "center" }}>
                  <T tone={color.paper} style={{ fontSize: 18, lineHeight: 26 }}>{s.tradeName.trim().charAt(0)}</T>
                </View>
                <View style={{ flex: 1 }}>
                  <T variant="head">{s.tradeName}</T>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <Icon name="pin" size={15} tone={color.thread} />
                    <T variant="small">{s.city}</T>
                  </View>
                </View>
              </View>
              {s.description ? <T tone={color.thread} numberOfLines={3}>{s.description}</T> : null}
             </Pressable>
            </Animated.View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
