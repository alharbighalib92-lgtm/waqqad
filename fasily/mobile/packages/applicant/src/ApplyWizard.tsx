import { useMemo, useState } from "react";
import { View } from "react-native";
import Animated, { FadeIn, FadeOut, SlideInLeft, SlideInRight } from "react-native-reanimated";
import { router } from "expo-router";
import { Button, CheckRow, Field, Notice, PickerField, Screen, SeamProgress, T, color } from "@fasily/ui";
import { api, appendFile, useSession, type PickedFile } from "@fasily/api";
import type { ApplicantAppConfig, FieldDef } from "./types";
import { FileField } from "./FileField";
import { PhoneVerify, type SentCode } from "./PhoneVerify";
import { latinDigits, maskDate } from "./digits";

/** Server field names a step owns, so a server error sends the person back to the right step. */
function namesOf(f: FieldDef): string[] {
  if (f.kind === "phone") return ["phone", "otp"];
  if (f.kind === "terms") return ["termsAccepted"];
  return [f.name];
}

export function ApplyWizard({ config }: { config: ApplicantAppConfig }) {
  const { signIn } = useSession();
  const { steps, portal } = config;
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [values, setValues] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, PickedFile | null>>({});
  const [terms, setTerms] = useState(false);
  const [sent, setSent] = useState<SentCode | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const titles = useMemo(() => steps.map((s) => s.title), [steps]);
  const set = (k: string, v: string) => {
    setValues((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: "" }));
  };

  /** Only "is it filled in" here; the server checks every rule again and its message wins. */
  const checkStep = (i: number): Record<string, string> => {
    const e: Record<string, string> = {};
    for (const f of steps[i].fields) {
      if (f.kind === "phone") {
        if (!values.phone) e.phone = "أدخل رقم الجوال.";
        else if ((values.otp ?? "").length !== 6) e.otp = "أرسل رمز التحقق وأدخله.";
      } else if (f.kind === "terms") {
        if (!terms) e.termsAccepted = "يلزم الموافقة على الشروط لإرسال الطلب.";
      } else if (f.kind === "file") {
        if (!f.optional && !files[f.name]) e[f.name] = "أرفق هذا المستند.";
      } else if (!("optional" in f && f.optional) && !(values[f.name] ?? "").trim()) {
        e[f.name] = f.kind === "pick" ? "اختر من القائمة." : "هذا الحقل مطلوب.";
      }
    }
    return e;
  };

  const go = (to: number) => {
    setDir(to > step ? 1 : -1);
    setStep(to);
    setBanner(null);
  };

  const next = () => {
    const e = checkStep(step);
    if (Object.keys(e).length) return setErrors((p) => ({ ...p, ...e }));
    if (step < steps.length - 1) return go(step + 1);
    submit();
  };

  const submit = async () => {
    setBusy(true);
    setBanner(null);
    const fd = new FormData();
    // The password goes exactly as typed; the server makes its digits ASCII when it hashes and when it checks.
    for (const [k, v] of Object.entries(values)) fd.append(k, k === "password" ? v : k === "nationalAddress" || k === "iban" ? latinDigits(v).toUpperCase() : latinDigits(v));
    for (const [k, f] of Object.entries(files)) appendFile(fd, k, f);
    if (terms) fd.append("terms", "on");
    const r = await api.applicant(portal).apply(fd);
    setBusy(false);
    if (!r.ok) {
      const errs = r.errors ?? {};
      setErrors(errs);
      const first = steps.findIndex((s) => s.fields.some((f) => namesOf(f).some((n) => errs[n])));
      if (first >= 0 && first !== step) go(first);
      setBanner(r.errors ? "راجع الحقول المظللة ثم أعد الإرسال." : r.error);
      return;
    }
    await signIn(r.data.token);
    router.replace("/status");
  };

  const s = steps[step];
  const entering = (dir === 1 ? SlideInLeft : SlideInRight).springify().damping(20).stiffness(160);

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <T variant="title">{config.applyLabel}</T>
        <Button label="إلغاء" variant="ghost" size="sm" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      </View>
      <SeamProgress steps={titles} current={step} />
      {banner ? (
        <Animated.View entering={FadeIn} exiting={FadeOut}>
          <Notice tone="error">{banner}</Notice>
        </Animated.View>
      ) : null}
      <Animated.View key={step} entering={entering} style={{ gap: 16 }}>
        {s.intro ? <T tone={color.thread}>{s.intro}</T> : null}
        {s.fields.map((f) => {
          switch (f.kind) {
            case "phone":
              return <PhoneVerify key="phone" portal={portal} phone={values.phone ?? ""} otp={values.otp ?? ""} onPhone={(v) => set("phone", v)} onOtp={(v) => set("otp", v)} sent={sent} onSent={setSent} errors={errors} />;
            case "terms":
              return (
                <View key="terms" style={{ gap: 8 }}>
                  <CheckRow label="أوافق على الشروط والأحكام وسياسة الخصوصية" checked={terms} onChange={(v) => { setTerms(v); setErrors((e) => ({ ...e, termsAccepted: "" })); }}>
                    <T>أوافق على الشروط والأحكام وسياسة الخصوصية، وعلى معالجة بياناتي وفق نظام حماية البيانات الشخصية.</T>
                  </CheckRow>
                  {errors.termsAccepted ? <T variant="small" tone={color.alert}>{errors.termsAccepted}</T> : null}
                </View>
              );
            case "file":
              return (
                <FileField
                  key={f.name}
                  label={f.label}
                  hint={f.hint}
                  optional={f.optional}
                  value={files[f.name] ?? null}
                  error={errors[f.name] || undefined}
                  onChange={(file, err) => {
                    setFiles((p) => ({ ...p, [f.name]: file }));
                    setErrors((e) => ({ ...e, [f.name]: err ?? "" }));
                  }}
                />
              );
            case "pick":
              return <PickerField key={f.name} label={f.label} value={values[f.name] ?? ""} options={f.options} onChange={(v) => set(f.name, v)} error={errors[f.name] || undefined} />;
            case "date":
              return <Field key={f.name} label={f.label} hint={f.hint ?? "بالميلادي: سنة-شهر-يوم"} value={values[f.name] ?? ""} onChangeText={(v) => set(f.name, maskDate(v))} placeholder="YYYY-MM-DD" keyboardType="number-pad" ltr error={errors[f.name] || undefined} />;
            default:
              return (
                <Field
                  key={f.name}
                  label={f.optional ? `${f.label} (اختياري)` : f.label}
                  hint={f.hint}
                  value={values[f.name] ?? ""}
                  onChangeText={(v) => set(f.name, f.uppercase ? v.toUpperCase() : v)}
                  keyboardType={f.keyboard === "numeric" ? "number-pad" : f.keyboard ?? "default"}
                  secureTextEntry={f.secure}
                  multiline={f.multiline}
                  autoCapitalize={f.uppercase ? "characters" : "none"}
                  autoComplete={f.autoComplete}
                  placeholder={f.placeholder}
                  ltr={f.ltr}
                  error={errors[f.name] || undefined}
                />
              );
          }
        })}
      </Animated.View>
      <View style={{ flex: 1 }} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        {step > 0 ? <Button label="السابق" variant="secondary" size="lg" onPress={() => go(step - 1)} style={{ flex: 1 }} /> : null}
        <Button label={step === steps.length - 1 ? config.submitLabel : "التالي"} size="lg" loading={busy} onPress={next} style={{ flex: 2 }} />
      </View>
    </Screen>
  );
}
