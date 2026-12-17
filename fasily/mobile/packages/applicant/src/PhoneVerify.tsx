import { useState } from "react";
import { View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Button, Field, Notice, OtpField, T } from "@fasily/ui";
import { api, displayPhone, type ApplicantPortal } from "@fasily/api";

/** Phone number plus the SMS code that proves it, inside the application's first step. */
export type SentCode = { phone: string; devCode: string | null };

/** `sent` lives in the wizard, so returning to this step after a server error keeps the code on screen. */
export function PhoneVerify({ portal, phone, otp, onPhone, onOtp, sent, onSent, errors }: { portal: ApplicantPortal; phone: string; otp: string; onPhone: (v: string) => void; onOtp: (v: string) => void; sent: SentCode | null; onSent: (s: SentCode | null) => void; errors: Record<string, string> }) {
  const sentTo = sent?.phone ?? null;
  const devCode = sent?.devCode ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    const r = await api.applicant(portal).sendCode(phone);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onSent({ phone: r.data.phone, devCode: r.data.devCode });
    onOtp("");
  };
  return (
    <View style={{ gap: 12 }}>
      <Field
        label="رقم الجوال"
        value={phone}
        onChangeText={(v) => {
          onPhone(v);
          if (sentTo) onSent(null);
        }}
        keyboardType="phone-pad"
        placeholder="05XXXXXXXX"
        ltr
        error={error ?? errors.phone}
      />
      {sentTo ? null : <Button label="أرسل رمز التحقق" variant="secondary" block loading={busy} disabled={!phone} onPress={send} />}
      {sentTo ? (
        <Animated.View entering={FadeInDown.duration(320)} style={{ gap: 12 }}>
          <T variant="small">أدخل الرمز المرسل إلى {displayPhone(sentTo)}</T>
          {devCode ? <Notice>بيئة اختبار: الرمز هو {devCode}</Notice> : null}
          <OtpField value={otp} onChange={onOtp} autoFocus={false} />
          <Button label="إعادة إرسال الرمز" variant="ghost" size="sm" loading={busy} onPress={send} />
          {errors.otp ? <T variant="small" tone="#b3261e">{errors.otp}</T> : null}
        </Animated.View>
      ) : errors.otp ? (
        <T variant="small" tone="#b3261e">{errors.otp}</T>
      ) : null}
    </View>
  );
}
