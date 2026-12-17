import { useEffect, useState } from "react";
import { I18nManager, Platform, Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { T } from "./Text";
import { color, radius } from "./tokens";

/** Two-or-more option switch; a black pill slides under the chosen option. */
export function Segmented<V extends string>({ options, value, onChange }: { options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const seg = width ? (width - 8) / options.length : 0;
  const x = useSharedValue(0);
  useEffect(() => {
    x.value = withSpring(index * seg, { damping: 18, stiffness: 220 });
  }, [index, seg, x]);
  // Physical anchor + signed translate: logical `start` is not converted for animated styles on the web.
  const rtl = Platform.OS === "web" || I18nManager.isRTL;
  const pill = useAnimatedStyle(() => ({ width: seg, transform: [{ translateX: rtl ? -x.value : x.value }] }));
  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ flexDirection: "row", backgroundColor: color.linen, borderRadius: radius.pill, padding: 4, height: 52 }}
    >
      {width ? <Animated.View style={[{ position: "absolute", top: 4, bottom: 4, [rtl ? "right" : "left"]: 4, borderRadius: radius.pill, backgroundColor: color.ink }, pill]} /> : null}
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={o.label}
            onPress={() => {
              if (active) return;
              if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
              onChange(o.value);
            }}
            style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
          >
            <T variant="label" tone={active ? color.paper : color.thread}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}
