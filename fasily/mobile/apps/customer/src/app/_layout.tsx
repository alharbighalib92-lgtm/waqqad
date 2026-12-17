import { useEffect } from "react";
import { I18nManager, Platform, View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { EnvBanner, color, useFasilyFonts } from "@fasily/ui";
import { SessionProvider } from "@fasily/api";

// Arabic-only app: right-to-left everywhere (native builds also force it through expo-localization).
if (Platform.OS !== "web" && !I18nManager.isRTL) {
  I18nManager.allowRTL(true);
  I18nManager.forceRTL(true);
}

export default function Root() {
  const fontsReady = useFasilyFonts();
  useEffect(() => {
    if (Platform.OS === "web") {
      document.documentElement.dir = "rtl";
      document.documentElement.lang = "ar";
      document.title = "فَصْلِي";
    }
  }, []);
  if (!fontsReady) return <View style={{ flex: 1, backgroundColor: color.paper }} />;
  return (
    <SafeAreaProvider>
      <SessionProvider storageKey="fasily.customer.session">
        <View style={{ flex: 1, direction: "rtl", backgroundColor: color.paper }}>
          <StatusBar style="dark" />
          <EnvBanner />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.paper }, animation: "slide_from_left" }} />
        </View>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
