import { Text, type TextProps, type TextStyle } from "react-native";
import { color, font } from "./tokens";

export type TextVariant = "display" | "title" | "head" | "body" | "small" | "label" | "caption";

const VARIANTS: Record<TextVariant, TextStyle> = {
  display: { fontFamily: font.display, fontSize: 32, lineHeight: 50 },
  title: { fontFamily: font.display, fontSize: 24, lineHeight: 38 },
  head: { fontFamily: font.bodySemi, fontSize: 18, lineHeight: 28 },
  body: { fontFamily: font.body, fontSize: 16, lineHeight: 26 },
  small: { fontFamily: font.body, fontSize: 13.5, lineHeight: 21, color: color.thread },
  label: { fontFamily: font.bodySemi, fontSize: 14.5, lineHeight: 22 },
  caption: { fontFamily: font.bodyMedium, fontSize: 11, lineHeight: 16, letterSpacing: 2.5, color: color.thread },
};

/** Typography with the FASILY scale. Direction comes from the app root (RTL). */
export function T({
  variant = "body",
  tone,
  center,
  style,
  ...rest
}: TextProps & { variant?: TextVariant; tone?: string; center?: boolean }) {
  return (
    <Text
      style={[{ color: color.ink, writingDirection: "rtl" }, VARIANTS[variant], tone ? { color: tone } : null, center ? { textAlign: "center" } : null, style]}
      {...rest}
    />
  );
}
