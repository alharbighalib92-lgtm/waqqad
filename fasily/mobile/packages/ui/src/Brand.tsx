import { useEffect } from "react";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { T } from "./Text";
import { color, font } from "./tokens";

/** Wordmark: فَصْلِي in Kufi, FASILY spaced beneath, and the app's own line (للتجار، للمفصّل). */
export function Logo({ sub, inverse, size = 30 }: { sub?: string; inverse?: boolean; size?: number }) {
  const fg = inverse ? color.paper : color.ink;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <T style={{ fontFamily: font.display, fontSize: size, lineHeight: size * 1.5 }} tone={fg}>فَصْلِي</T>
      <View style={{ gap: 0 }}>
        <T variant="caption" tone={inverse ? "rgba(255,255,255,0.6)" : color.thread}>FASILY</T>
        {sub ? <T style={{ fontFamily: font.bodySemi, fontSize: 13, lineHeight: 18 }} tone={fg}>{sub}</T> : null}
      </View>
    </View>
  );
}

/** Never shown in production builds: tells testers the data here is not real. */
export function EnvBanner() {
  if (process.env.EXPO_PUBLIC_APP_ENV === "production") return null;
  return (
    <View style={{ backgroundColor: color.ink, paddingVertical: 5 }}>
      <T center style={{ fontSize: 12, lineHeight: 18 }} tone={color.paper}>بيئة اختبار — البيانات هنا ليست حقيقية</T>
    </View>
  );
}

// Long-sleeved thobe: shoulders, sleeves to the wrist, straight body to the ankle (same drawing as the website).
const THOBE = "M118 22 L150 40 L182 22 L228 40 L268 300 L240 306 L216 150 L224 384 L76 384 L84 150 L60 306 L32 300 L72 40 Z";
const THOBE_LENGTH = 1688;
const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * The thobe sews itself: a faint stitched outline appears first, then an unbroken ink line runs along it
 * like a seam being closed. Plays once; with reduced motion it is simply drawn.
 */
export function ThobeMark({ size = 220, inverse, delay = 250 }: { size?: number; inverse?: boolean; delay?: number }) {
  const reduced = useReducedMotion();
  const offset = useSharedValue(reduced ? 0 : THOBE_LENGTH);
  useEffect(() => {
    if (!reduced) offset.value = withDelay(delay, withTiming(0, { duration: 2200, easing: Easing.inOut(Easing.cubic) }));
  }, [reduced, delay, offset]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: offset.value }));
  const ink = inverse ? color.paper : color.ink;
  return (
    <View accessibilityLabel="رسم ثوب" style={{ width: size, height: size * 1.3, alignSelf: "center" }}>
      <Svg viewBox="0 0 300 400" width="100%" height="100%">
        <Path d={THOBE} fill="none" stroke={inverse ? "rgba(255,255,255,0.28)" : color.seam} strokeWidth={2} strokeDasharray="7 7" strokeLinejoin="round" />
        <Path d="M150 40 L150 384" fill="none" stroke={inverse ? "rgba(255,255,255,0.2)" : color.seam} strokeWidth={1.5} strokeDasharray="4 8" />
        <AnimatedPath
          d={THOBE}
          fill="none"
          stroke={ink}
          strokeWidth={2.6}
          strokeLinejoin="round"
          strokeLinecap="round"
          strokeDasharray={`${THOBE_LENGTH} ${THOBE_LENGTH}`}
          animatedProps={props}
        />
      </Svg>
    </View>
  );
}
