import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Icon, OptionIcon, T, color, radius } from "@fasily/ui";
import { api, useSession } from "@fasily/api";

/** On the approved store's home: the way into its fabrics and tailoring options, with live counts. */
export function StoreTools() {
  const { token } = useSession();
  const [counts, setCounts] = useState<{ fabrics: number; visible: number; options: number } | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      api.store(token).catalog().then((r) => {
        if (r.ok) setCounts({ fabrics: r.data.fabrics.length, visible: r.data.fabrics.filter((f) => f.active).length, options: r.data.options.filter((o) => o.offered).length });
      });
    }, [token]),
  );
  const row = (title: string, sub: string, href: "/catalog" | "/catalog/options" | "/storefront", icon: React.ReactNode) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={() => router.push(href)}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderRadius: radius.card, backgroundColor: color.linen, transform: [{ scale: pressed ? 0.98 : 1 }] })}
    >
      <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: color.paper, alignItems: "center", justifyContent: "center" }}>{icon}</View>
      <View style={{ flex: 1 }}>
        <T variant="head">{title}</T>
        <T variant="small">{sub}</T>
      </View>
      <View style={{ transform: [{ scaleX: -1 }] }}>
        <Icon name="back" size={20} tone={color.thread} />
      </View>
    </Pressable>
  );
  return (
    <Animated.View entering={FadeInDown.delay(120)} style={{ gap: 10 }}>
      <T variant="head">متجرك</T>
      {row("واجهة المتجر", "البنر والشعار والصور والتواصل والعروض", "/storefront", <Icon name="store" />)}
      {row("الأقمشة", counts?.fabrics ? `عدد الأقمشة ${counts.fabrics}، الظاهر للعملاء ${counts.visible}` : "أضف أقمشتك وأسعارها", "/catalog", <Icon name="scissors" />)}
      {row("خيارات التفصيل", counts?.options ? `الخيارات المفعّلة ${counts.options}` : "الياقة والصدر والجيب والكم", "/catalog/options", <OptionIcon code="chest_round" size={40} />)}
    </Animated.View>
  );
}
