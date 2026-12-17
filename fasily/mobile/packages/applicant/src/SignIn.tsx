import { useState } from "react";
import { View } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeOut } from "react-native-reanimated";
import { router } from "expo-router";
import { Appear, Button, Field, Logo, Notice, OtpField, Screen, T } from "@fasily/ui";
import { api, displayPhone, useSession } from "@fasily/api";
import type { ApplicantAppConfig } from "./types";

/** Password first, then the SMS code: both are required for a store or Mufassal account. */
export function SignIn({ config }: { config: ApplicantAppConfig }) {
  const { signIn } = useSession();
  const client = api.applicant(config.portal);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<{ value: string; phone: string; devCode: string | null } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    const r = await client.login(phone, password);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setChallenge({ value: r.data.challenge, phone: r.data.phone, devCode: r.data.devCode });
    setCode("");
  };
  const finish = async () => {
    if (!challenge) return;
    setBusy(true);
    setError(null);
    const r = await client.verify(challenge.value, code);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    await signIn(r.data.token);
    router.replace("/status");
  };

  return (
    <Screen>
      <Appear order={0} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Logo sub={config.sub} size={26} />
        <Button label="رجوع" variant="ghost" size="sm" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      </Appear>
      <Appear order={1} style={{ gap: 6 }}>
        <T variant="title">تسجيل الدخول</T>
        <T variant="small">{challenge ? "خطوة أخيرة: رمز التحقق." : "كلمة المرور ثم رمز يصل إلى جوالك."}</T>
      </Appear>
      {error ? (
        <Animated.View entering={FadeIn} exiting={FadeOut}>
          <Notice tone="error">{error}</Notice>
        </Animated.View>
      ) : null}
      {!challenge ? (
        <Animated.View key="pw" entering={FadeInDown.duration(320)} style={{ gap: 14 }}>
          <Field label="رقم الجوال" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="05XXXXXXXX" ltr autoComplete="tel" />
          <Field label="كلمة المرور" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" ltr />
          <Button label="متابعة" size="lg" block loading={busy} disabled={!phone || !password} onPress={start} />
        </Animated.View>
      ) : (
        <Animated.View key="otp" entering={FadeInDown.duration(320)} style={{ gap: 16 }}>
          <T>أرسلنا رمزاً إلى <T variant="label">{displayPhone(challenge.phone)}</T></T>
          {challenge.devCode ? <Notice>بيئة اختبار: الرمز هو {challenge.devCode}</Notice> : null}
          <OtpField value={code} onChange={setCode} />
          <Button label="دخول" size="lg" block loading={busy} disabled={code.length !== 6} onPress={finish} />
          <View style={{ flexDirection: "row" }}>
            <Button label="بدء من جديد" variant="ghost" onPress={() => setChallenge(null)} />
          </View>
        </Animated.View>
      )}
    </Screen>
  );
}
