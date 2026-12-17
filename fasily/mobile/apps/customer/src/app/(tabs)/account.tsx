import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeOut } from "react-native-reanimated";
import { Appear, Button, Field, Logo, Notice, OtpField, Screen, Segmented, Stitches, T, color, radius } from "@fasily/ui";
import { api, displayPhone, formatDate, useSession, type CustomerProfile } from "@fasily/api";

type Mode = "login" | "register";

function SignedOut() {
  const { signIn } = useSession();
  const [mode, setMode] = useState<Mode>("login");
  const [step, setStep] = useState<"form" | "code">("form");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const switchMode = (m: Mode) => {
    setMode(m);
    setStep("form");
    setError(null);
    setFieldErrors({});
    setCode("");
  };

  const send = async () => {
    setBusy(true);
    setError(null);
    setFieldErrors({});
    if (mode === "register" && fullName.trim().length < 3) {
      setFieldErrors({ fullName: "اكتب اسمك الكامل." });
      setBusy(false);
      return;
    }
    const r = await api.customer.sendCode(phone, mode);
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      setFieldErrors(r.errors ?? {});
      return;
    }
    setSentTo(r.data.phone);
    setDevCode(r.data.devCode);
    setCode("");
    setStep("code");
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    const r = mode === "login" ? await api.customer.login(phone, code) : await api.customer.register({ fullName, phone, email: email || undefined, otp: code });
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      if (r.errors && Object.keys(r.errors).some((k) => k !== "otp")) {
        setFieldErrors(r.errors);
        setStep("form");
      }
      return;
    }
    await signIn(r.data.token);
  };

  return (
    <Screen edges={["top"]}>
      <Appear order={0}>
        <Logo />
      </Appear>
      <Appear order={1} style={{ gap: 6 }}>
        <T variant="title">{mode === "login" ? "أهلاً بعودتك" : "حساب جديد"}</T>
        <T variant="small">نرسل رمز تحقق إلى جوالك. لا كلمات مرور تحفظها.</T>
      </Appear>
      <Appear order={2}>
        <Segmented options={[{ value: "login", label: "دخول" }, { value: "register", label: "حساب جديد" }]} value={mode} onChange={switchMode} />
      </Appear>
      {error ? (
        <Animated.View entering={FadeIn} exiting={FadeOut}>
          <Notice tone="error">{error}</Notice>
        </Animated.View>
      ) : null}
      {step === "form" ? (
        <Animated.View key={`form-${mode}`} entering={FadeInDown.duration(320)} style={{ gap: 14 }}>
          {mode === "register" ? <Field label="الاسم الكامل" value={fullName} onChangeText={setFullName} autoComplete="name" error={fieldErrors.fullName} /> : null}
          <Field label="رقم الجوال" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="05XXXXXXXX" ltr autoComplete="tel" error={fieldErrors.phone} />
          {mode === "register" ? <Field label="البريد الإلكتروني (اختياري)" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" ltr error={fieldErrors.email} /> : null}
          <Button label="أرسل رمز التحقق" size="lg" block loading={busy} disabled={!phone} onPress={send} />
          {mode === "register" ? <T variant="small" center>بإنشاء الحساب توافق على معالجة بياناتك وفق نظام حماية البيانات الشخصية.</T> : null}
        </Animated.View>
      ) : (
        <Animated.View key="code" entering={FadeInDown.duration(320)} style={{ gap: 16 }}>
          <T>أرسلنا رمزاً من ستة أرقام إلى <T variant="label">{displayPhone(sentTo)}</T></T>
          {devCode ? <Notice>بيئة اختبار: الرمز هو {devCode}</Notice> : null}
          <OtpField value={code} onChange={setCode} />
          <Button label={mode === "login" ? "دخول" : "إنشاء الحساب"} size="lg" block loading={busy} disabled={code.length !== 6} onPress={verify} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Button label="تغيير الرقم" variant="ghost" onPress={() => setStep("form")} style={{ flex: 1 }} />
            <Button label="إعادة الإرسال" variant="ghost" onPress={send} disabled={busy} style={{ flex: 1 }} />
          </View>
        </Animated.View>
      )}
    </Screen>
  );
}

function Row({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: color.seam, gap: 12 }}>
      <T variant="small">{label}</T>
      <T variant="label" style={ltr ? { writingDirection: "ltr" } : undefined}>{value}</T>
    </View>
  );
}

function SignedIn({ token }: { token: string }) {
  const { signOut } = useSession();
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api.customer.me(token);
    if (r.ok) setProfile(r.data.profile);
    else if (r.status === 401) await signOut();
    else setError(r.error);
  }, [token, signOut]);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <Screen edges={["top"]}>
      <Appear order={0}>
        <T variant="title">حسابي</T>
      </Appear>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Animated.View entering={FadeInDown.springify().damping(16)} style={{ backgroundColor: color.ink, borderRadius: radius.card, padding: 24, gap: 18, minHeight: 190, justifyContent: "space-between" }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
          <Logo inverse size={24} />
          <T variant="small" tone={color.chalk}>بطاقة العميل</T>
        </View>
        <Stitches tone="rgba(255,255,255,0.3)" />
        <View style={{ gap: 2 }}>
          <T variant="head" tone={color.paper}>{profile?.fullName ?? " "}</T>
          <T tone={color.chalk} style={{ writingDirection: "ltr", alignSelf: "flex-start", letterSpacing: 2 }}>{profile?.customerNo ?? " "}</T>
        </View>
      </Animated.View>
      {profile ? (
        <Animated.View entering={FadeIn.delay(200)}>
          <Row label="الجوال" value={displayPhone(profile.phone)} ltr />
          <Row label="البريد الإلكتروني" value={profile.email ?? "غير مضاف"} ltr={!!profile.email} />
          <Row label="عضو منذ" value={formatDate(profile.createdAt)} />
        </Animated.View>
      ) : null}
      <View style={{ backgroundColor: color.linen, borderRadius: 14, padding: 14 }}>
        <T variant="small">طلباتك ومقاساتك ستظهر هنا عند فتح الطلب في التحديث القادم.</T>
      </View>
      <Button label="تسجيل الخروج" variant="secondary" block onPress={signOut} />
    </Screen>
  );
}

export default function Account() {
  const { token, ready } = useSession();
  if (!ready) return null;
  return token ? <SignedIn token={token} /> : <SignedOut />;
}
