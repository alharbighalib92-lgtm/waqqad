import { useEffect, type ReactNode } from "react";
import { I18nManager, Platform, View } from "react-native";
import { Redirect, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { EnvBanner, color, useFasilyFonts } from "@fasily/ui";
import { SessionProvider, useSession } from "@fasily/api";
import type { ApplicantAppConfig } from "./types";
import { Welcome } from "./Welcome";

if (Platform.OS !== "web" && !I18nManager.isRTL) {
  I18nManager.allowRTL(true);
  I18nManager.forceRTL(true);
}

/** Root layout for an applicant app: fonts, right-to-left, the session store, and a header-less stack. */
export function ApplicantRoot({ config, title }: { config: ApplicantAppConfig; title: string }) {
  const fontsReady = useFasilyFonts();
  useEffect(() => {
    if (Platform.OS === "web") {
      document.documentElement.dir = "rtl";
      document.documentElement.lang = "ar";
      document.title = title;
    }
  }, [title]);
  if (!fontsReady) return <View style={{ flex: 1, backgroundColor: color.ink }} />;
  return (
    <SafeAreaProvider>
      <SessionProvider storageKey={config.storageKey}>
        <View style={{ flex: 1, direction: "rtl", backgroundColor: color.paper }}>
          <StatusBar style="auto" />
          <EnvBanner />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.paper }, animation: "slide_from_left" }} />
        </View>
      </SessionProvider>
    </SafeAreaProvider>
  );
}

/** `/`: signed-in people go straight to their status; everyone else sees the welcome screen. */
export function ApplicantIndex({ config }: { config: ApplicantAppConfig }): ReactNode {
  const { token, ready } = useSession();
  if (!ready) return <View style={{ flex: 1, backgroundColor: color.ink }} />;
  if (token) return <Redirect href="/status" />;
  return <Welcome config={config} />;
}
