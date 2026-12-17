import { useState, type ReactNode } from "react";
import { FlatList, Modal, Pressable, TextInput, View, type TextInputProps } from "react-native";
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown, interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { T } from "./Text";
import { color, font, radius } from "./tokens";

const AnimatedInput = Animated.createAnimatedComponent(TextInput);

function Labelled({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <T variant="label">{label}</T>
      {children}
      {error ? (
        <Animated.View entering={FadeIn.duration(180)}>
          <T variant="small" tone={color.alert} accessibilityRole="alert">{error}</T>
        </Animated.View>
      ) : hint ? (
        typeof hint === "string" ? <T variant="small">{hint}</T> : hint
      ) : null}
    </View>
  );
}

/** Text field: the border and fill ease from linen to ink as it takes focus. */
export function Field({ label, hint, error, ltr, style, onFocus, onBlur, ...input }: TextInputProps & { label: string; hint?: ReactNode; error?: string; ltr?: boolean }) {
  const focus = useSharedValue(0);
  const anim = useAnimatedStyle(() => ({
    borderColor: error ? color.alert : interpolateColor(focus.value, [0, 1], [color.linen, color.ink]),
    backgroundColor: interpolateColor(focus.value, [0, 1], [color.linen, color.paper]),
  }));
  return (
    <Labelled label={label} hint={hint} error={error}>
      <AnimatedInput
        accessibilityLabel={label}
        placeholderTextColor={color.chalk}
        onFocus={(e) => {
          focus.value = withTiming(1, { duration: 180 });
          onFocus?.(e);
        }}
        onBlur={(e) => {
          focus.value = withTiming(0, { duration: 220 });
          onBlur?.(e);
        }}
        style={[
          {
            minHeight: 54,
            borderRadius: radius.field,
            borderWidth: 1.5,
            paddingHorizontal: 16,
            fontFamily: font.body,
            fontSize: 17,
            color: color.ink,
            textAlign: ltr ? "left" : "right",
            writingDirection: ltr ? "ltr" : "rtl",
          },
          input.multiline ? { minHeight: 110, paddingTop: 14, textAlignVertical: "top" } : null,
          anim,
          style,
        ]}
        {...input}
      />
    </Labelled>
  );
}

/** A choice from a list (cities, banks): opens a sheet that slides up from the bottom. */
export function PickerField({ label, value, options, onChange, placeholder = "اختر", error }: { label: string; value: string; options: readonly string[]; onChange: (v: string) => void; placeholder?: string; error?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Labelled label={label} error={error}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => setOpen(true)}
        style={{ minHeight: 54, borderRadius: radius.field, backgroundColor: color.linen, borderWidth: 1.5, borderColor: error ? color.alert : color.linen, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
      >
        <T style={{ fontSize: 17 }} tone={value ? color.ink : color.chalk}>{value || placeholder}</T>
        <T tone={color.thread}>⌄</T>
      </Pressable>
      <Modal visible={open} transparent animationType="none" onRequestClose={() => setOpen(false)}>
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "flex-end" }}>
          <Pressable style={{ flex: 1 }} onPress={() => setOpen(false)} accessibilityLabel="إغلاق" />
          <Animated.View
            entering={SlideInDown.springify().damping(20)}
            exiting={SlideOutDown.duration(200)}
            style={{ backgroundColor: color.paper, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: "70%", paddingTop: 10, paddingBottom: 24, direction: "rtl" }}
          >
            <View style={{ alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: color.seam, marginBottom: 10 }} />
            <T variant="head" style={{ paddingHorizontal: 24, marginBottom: 6 }}>{label}</T>
            <FlatList
              data={options as string[]}
              keyExtractor={(x) => x}
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item}
                  onPress={() => {
                    onChange(item);
                    setOpen(false);
                  }}
                  style={({ pressed }) => ({ paddingVertical: 15, paddingHorizontal: 24, backgroundColor: pressed ? color.linen : "transparent", flexDirection: "row", justifyContent: "space-between" })}
                >
                  <T style={{ fontSize: 17, fontFamily: item === value ? font.bodySemi : font.body }}>{item}</T>
                  {item === value ? <T>✓</T> : null}
                </Pressable>
              )}
            />
          </Animated.View>
        </Animated.View>
      </Modal>
    </Labelled>
  );
}

/** A yes/no the user must tick (terms). */
export function CheckRow({ checked, onChange, children, label }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; label: string }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked }} onPress={() => onChange(!checked)} style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
      <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: color.ink, backgroundColor: checked ? color.ink : color.paper, alignItems: "center", justifyContent: "center", marginTop: 2 }}>
        {checked ? <T tone={color.paper} style={{ fontSize: 14, lineHeight: 18 }}>✓</T> : null}
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </Pressable>
  );
}
