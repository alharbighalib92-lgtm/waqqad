import type { ReactNode } from "react";
import Animated, { FadeInDown } from "react-native-reanimated";
import { T } from "./Text";
import { color, radius } from "./tokens";

const TONES = {
  info: { bg: color.linen, fg: color.ink },
  error: { bg: color.alertSoft, fg: color.alert },
  success: { bg: color.okSoft, fg: color.ok },
} as const;

export function Notice({ tone = "info", children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  const t = TONES[tone];
  return (
    <Animated.View entering={FadeInDown.duration(260)} accessibilityRole={tone === "error" ? "alert" : undefined} style={{ backgroundColor: t.bg, borderRadius: radius.field, paddingVertical: 12, paddingHorizontal: 16 }}>
      {typeof children === "string" ? <T tone={t.fg} style={{ fontSize: 15 }}>{children}</T> : children}
    </Animated.View>
  );
}
