import { useEffect } from "react";
import { Pressable } from "react-native";
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { T } from "./Text";
import { color, radius } from "./tokens";

/** Filter pill: ink when chosen, linen otherwise, with a quick colour fade between. */
export function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const v = useSharedValue(active ? 1 : 0);
  useEffect(() => {
    v.value = withTiming(active ? 1 : 0, { duration: 200 });
  }, [active, v]);
  const s = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(v.value, [0, 1], [color.linen, color.ink]) }));
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} accessibilityLabel={label} onPress={onPress}>
      <Animated.View style={[{ height: 40, paddingHorizontal: 18, borderRadius: radius.pill, justifyContent: "center" }, s]}>
        <T variant="label" tone={active ? color.paper : color.ink}>{label}</T>
      </Animated.View>
    </Pressable>
  );
}
