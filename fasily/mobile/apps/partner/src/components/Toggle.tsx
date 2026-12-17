import { useEffect } from "react";
import { I18nManager, Platform, Pressable, View } from "react-native";
import Animated, { interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { T, color } from "@fasily/ui";

/** An on/off row: the knob slides and the track fills with ink when on. */
export function Toggle({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const reduced = useReducedMotion();
  const p = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    p.value = reduced ? (value ? 1 : 0) : withSpring(value ? 1 : 0, { damping: 18, stiffness: 220 });
  }, [value, reduced, p]);
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(p.value, [0, 1], [color.seam, color.ink]) }));
  // Physical anchor + signed translate (as in Segmented): off sits at the start, on slides to the end, like a mirrored iOS switch.
  const rtl = Platform.OS === "web" || I18nManager.isRTL;
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: (rtl ? -20 : 20) * p.value }] }));
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={{ flexDirection: "row", alignItems: "center", gap: 14, opacity: disabled ? 0.5 : 1 }}
    >
      <View style={{ flex: 1 }}>
        <T variant="label">{label}</T>
        {hint ? <T variant="small">{hint}</T> : null}
      </View>
      <Animated.View style={[{ width: 52, height: 32, borderRadius: 16 }, track]}>
        <Animated.View style={[{ position: "absolute", top: 3, [rtl ? "right" : "left"]: 3, width: 26, height: 26, borderRadius: 13, backgroundColor: color.paper }, knob]} />
      </Animated.View>
    </Pressable>
  );
}
