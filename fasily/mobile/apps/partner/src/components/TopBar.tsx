import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { Icon, T, color } from "@fasily/ui";

/** Title row for the store's own screens, with a way back to the store home. */
export function TopBar({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="رجوع"
        hitSlop={10}
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/status"))}
        style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: color.linen, alignItems: "center", justifyContent: "center" }}
      >
        <Icon name="back" size={20} />
      </Pressable>
      <T variant="title" style={{ flex: 1 }}>
        {title}
      </T>
      {action}
    </View>
  );
}
