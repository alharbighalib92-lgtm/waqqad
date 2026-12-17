import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View, type StyleProp, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { FadeInDown, useReducedMotion } from "react-native-reanimated";
import { color, radius } from "./tokens";

/** A scrolling page, centred and width-limited on tablets and the web preview. */
export function Screen({ children, dark, padded = true, edges }: { children: ReactNode; dark?: boolean; padded?: boolean; edges?: ("top" | "bottom")[] }) {
  return (
    <SafeAreaView edges={edges ?? ["top", "bottom"]} style={{ flex: 1, backgroundColor: dark ? color.ink : color.paper }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, alignItems: "center" }}>
          <View style={{ width: "100%", maxWidth: 560, flexGrow: 1, padding: padded ? 24 : 0, gap: 20 }}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Entrance: blocks rise into place in order, once per screen. Off when the system asks for reduced motion. */
export function Appear({ children, order = 0, style }: { children: ReactNode; order?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View entering={reduced ? undefined : FadeInDown.delay(order * 90).duration(480)} style={style}>
      {children}
    </Animated.View>
  );
}

export function Card({ children, tone = "linen", style }: { children: ReactNode; tone?: "linen" | "outline" | "ink"; style?: StyleProp<ViewStyle> }) {
  return (
    <View
      style={[
        { borderRadius: radius.card, padding: 20, gap: 12 },
        tone === "linen" ? { backgroundColor: color.linen } : tone === "ink" ? { backgroundColor: color.ink } : { borderWidth: 1, borderColor: color.seam, backgroundColor: color.paper },
        style,
      ]}
    >
      {children}
    </View>
  );
}
