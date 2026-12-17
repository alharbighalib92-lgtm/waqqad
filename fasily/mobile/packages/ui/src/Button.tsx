import { ActivityIndicator, Platform, Pressable, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { T } from "./Text";
import { color, font, radius } from "./tokens";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** `inverse` and `outline` are for ink backgrounds. */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "inverse" | "outline";
const BG: Record<Variant, string> = { primary: color.ink, secondary: color.linen, ghost: "transparent", danger: color.paper, inverse: color.paper, outline: "transparent" };
const FG: Record<Variant, string> = { primary: color.paper, secondary: color.ink, ghost: color.ink, danger: color.alert, inverse: color.ink, outline: color.paper };
const SIZE = { sm: { height: 40, paddingHorizontal: 16, fontSize: 14.5 }, md: { height: 52, paddingHorizontal: 22, fontSize: 16 }, lg: { height: 58, paddingHorizontal: 28, fontSize: 17 } };

/** The one button. It gives under the finger (spring) and ticks on phones, so every press is felt. */
export function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  disabled,
  loading,
  block,
  style,
  testID,
}: {
  label: string;
  onPress?: () => void;
  variant?: Variant;
  size?: keyof typeof SIZE;
  disabled?: boolean;
  loading?: boolean;
  block?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const s = SIZE[size];
  const off = disabled || loading;
  return (
    <AnimatedPressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPressIn={() => {
        if (!reduced) scale.value = withSpring(0.965, { damping: 18, stiffness: 420 });
      }}
      onPressOut={() => {
        scale.value = withSpring(1, { damping: 14, stiffness: 300 });
      }}
      onPress={() => {
        if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
        onPress?.();
      }}
      style={[
        {
          height: s.height,
          paddingHorizontal: s.paddingHorizontal,
          borderRadius: radius.pill,
          backgroundColor: BG[variant],
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          gap: 8,
          borderWidth: variant === "danger" ? 1 : variant === "outline" ? 1.5 : 0,
          borderColor: variant === "danger" ? "rgba(179,38,30,0.35)" : variant === "outline" ? "rgba(255,255,255,0.4)" : "transparent",
          opacity: disabled ? 0.38 : 1,
        },
        block ? { alignSelf: "stretch" } : { alignSelf: "flex-start" },
        anim,
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={FG[variant]} /> : <T style={{ color: FG[variant], fontFamily: font.bodySemi, fontSize: s.fontSize }}>{label}</T>}
    </AnimatedPressable>
  );
}
