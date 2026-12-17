import { View } from "react-native";
import { router } from "expo-router";
import { Appear, Button, Logo, Screen, Stitches, T, ThobeMark, color } from "@fasily/ui";
import type { ApplicantAppConfig } from "./types";
import { TapeMark } from "./TapeMark";

/** First screen of the partner and Mufassal apps: ink background, the app's mark, two clear ways in. */
export function Welcome({ config }: { config: ApplicantAppConfig }) {
  return (
    <Screen dark>
      <Appear order={0}>
        <Logo inverse sub={config.sub} />
      </Appear>
      <View style={{ flex: 1, justifyContent: "center", gap: 8 }}>
        {config.hero === "thobe" ? <ThobeMark size={130} inverse delay={400} /> : <TapeMark inverse delay={400} />}
        <Appear order={2} style={{ gap: 12 }}>
          <T variant="display" tone={color.paper}>{config.welcomeTitle}</T>
          <T tone="rgba(255,255,255,0.7)">{config.welcomeBody}</T>
        </Appear>
        <Appear order={3} style={{ gap: 10, marginTop: 10 }}>
          <Stitches tone="rgba(255,255,255,0.25)" />
          {config.promises.map((p) => (
            <View key={p} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color.paper, marginTop: 10 }} />
              <T tone="rgba(255,255,255,0.85)" style={{ flex: 1 }}>{p}</T>
            </View>
          ))}
        </Appear>
      </View>
      <Appear order={4} style={{ gap: 10 }}>
        <Button label={config.applyLabel} variant="inverse" size="lg" block onPress={() => router.push("/apply")} />
        <Button label="لدي حساب، تسجيل الدخول" variant="outline" size="lg" block onPress={() => router.push("/login")} />
      </Appear>
    </Screen>
  );
}
