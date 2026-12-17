import { useEffect, useRef, type ComponentRef } from "react";
import { Pressable, TextInput, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { T } from "./Text";
import { color, font, radius } from "./tokens";

function Box({ char, active }: { char: string; active: boolean }) {
  const reduced = useReducedMotion();
  const pop = useSharedValue(1);
  const glow = useSharedValue(0);
  useEffect(() => {
    if (char && !reduced) pop.value = withSequence(withTiming(1.12, { duration: 90 }), withSpring(1, { damping: 12 }));
  }, [char, reduced, pop]);
  useEffect(() => {
    glow.value = active && !reduced ? withRepeat(withSequence(withTiming(1, { duration: 550 }), withTiming(0.35, { duration: 550 })), -1) : withTiming(active ? 1 : 0);
  }, [active, reduced, glow]);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }], borderColor: active ? `rgba(0,0,0,${0.25 + glow.value * 0.75})` : char ? color.ink : color.linen }));
  return (
    <Animated.View style={[{ flex: 1, aspectRatio: 0.86, maxWidth: 56, borderRadius: radius.field, borderWidth: 1.5, backgroundColor: char ? color.paper : color.linen, alignItems: "center", justifyContent: "center" }, anim]}>
      <T style={{ fontFamily: font.bodySemi, fontSize: 24, lineHeight: 32 }}>{char}</T>
    </Animated.View>
  );
}

/** Six boxes for the SMS code. The box waiting for the next digit breathes; each digit lands with a small pop. */
export function OtpField({ value, onChange, autoFocus = true }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  const digits = value.split("");
  return (
    <Pressable onPress={() => ref.current?.focus()} style={{ position: "relative" }} accessible={false}>
      <View style={{ flexDirection: "row", gap: 8, justifyContent: "center", direction: "ltr" }}>
        {Array.from({ length: 6 }, (_, i) => (
          <Box key={i} char={digits[i] ?? ""} active={i === Math.min(value.length, 5) && value.length < 6} />
        ))}
      </View>
      <TextInput
        ref={ref}
        accessibilityLabel="رمز التحقق"
        value={value}
        onChangeText={(t) => onChange(t.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "").slice(0, 6))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        autoFocus={autoFocus}
        maxLength={6}
        caretHidden
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0.01, color: "transparent" }}
      />
    </Pressable>
  );
}
