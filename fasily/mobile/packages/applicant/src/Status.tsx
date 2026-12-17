import { useCallback, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming, cancelAnimation } from "react-native-reanimated";
import { Redirect } from "expo-router";
import { Button, Card, Field, Icon, Logo, Notice, PickerField, Screen, SeamTimeline, STATUS_EXPLAIN, STATUS_LABEL, StatusBadge, T, color, radius } from "@fasily/ui";
import { api, appendFile, formatDate, useSession, type ApplicantAccount, type PickedFile } from "@fasily/api";
import type { ApplicantAppConfig } from "./types";
import { FileField } from "./FileField";
import { latinDigits, maskDate } from "./digits";

function RefreshButton({ onPress, spinning }: { onPress: () => void; spinning: boolean }) {
  const r = useSharedValue(0);
  useEffect(() => {
    if (spinning) r.value = withRepeat(withTiming(360, { duration: 800 }), -1, false);
    else {
      cancelAnimation(r);
      r.value = 0;
    }
  }, [spinning, r]);
  const s = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.value}deg` }] }));
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="تحديث" onPress={onPress} hitSlop={10} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: color.linen, alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={s}>
        <Icon name="refresh" size={20} />
      </Animated.View>
    </Pressable>
  );
}

function Upload({ account, token, portal, onDone }: { account: ApplicantAccount; token: string; portal: ApplicantAppConfig["portal"]; onDone: () => void }) {
  const [label, setLabel] = useState("");
  const [file, setFile] = useState<PickedFile | null>(null);
  const [expiresOn, setExpiresOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const type = account.uploadTypes.find((t) => t.label === label);
  const send = async () => {
    if (!type || !file) return;
    setBusy(true);
    setMsg(null);
    const fd = new FormData();
    fd.append("docType", type.docType);
    if (type.needsExpiry) fd.append("expiresOn", latinDigits(expiresOn));
    appendFile(fd, "file", file);
    const r = await api.applicant(portal).upload(fd, token);
    setBusy(false);
    if (!r.ok) return setMsg({ tone: "error", text: r.error });
    setMsg({ tone: "success", text: "رُفع المستند، وعاد طلبك إلى المراجعة." });
    setFile(null);
    setExpiresOn("");
    setLabel("");
    onDone();
  };
  return (
    <Card tone="outline" style={{ gap: 14 }}>
      <T variant="head">رفع مستند</T>
      <T variant="small">ارفع المستند المطلوب أو نسخة محدّثة منه. يُراجع قبل اعتماده.</T>
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      <PickerField label="نوع المستند" value={label} options={account.uploadTypes.map((t) => t.label)} onChange={setLabel} />
      {type?.needsExpiry ? <Field label="تاريخ الانتهاء" value={expiresOn} onChangeText={(v) => setExpiresOn(maskDate(v))} placeholder="YYYY-MM-DD" keyboardType="number-pad" ltr /> : null}
      {type ? <FileField label={type.label} value={file} onChange={(f, err) => { setFile(f); if (err) setMsg({ tone: "error", text: err }); }} /> : null}
      <Button label="رفع المستند" block loading={busy} disabled={!type || !file || (type.needsExpiry && expiresOn.length !== 10)} onPress={send} />
    </Card>
  );
}

/** The applicant's home after applying: where the request stands, what happened, and what to send next. */
export function Status({ config }: { config: ApplicantAppConfig }) {
  const { token, ready, signOut } = useSession();
  const [data, setData] = useState<{ account: ApplicantAccount; user: { fullName: string } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    const r = await api.applicant(config.portal).me(token);
    setLoading(false);
    if (r.ok) {
      setData(r.data);
      setError(null);
    } else if (r.status === 401) await signOut();
    else setError(r.error);
  }, [token, config.portal, signOut]);
  useEffect(() => {
    load();
  }, [load]);

  if (ready && !token) return <Redirect href="/" />;
  const a = data?.account;
  const first = data?.user.fullName.split(" ")[0];
  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Logo sub={config.sub} size={26} />
        <RefreshButton onPress={load} spinning={loading} />
      </View>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {a ? (
        <>
          <Animated.View entering={FadeInDown.springify().damping(16)} style={{ backgroundColor: color.ink, borderRadius: radius.card, padding: 24, gap: 14 }}>
            <T variant="small" tone="rgba(255,255,255,0.6)">أهلاً {first}</T>
            <T variant="title" tone={color.paper}>{a.displayName}</T>
            <View style={{ flexDirection: "row" }}>
              <StatusBadge status={a.status} inverse />
            </View>
            <T tone="rgba(255,255,255,0.8)">{STATUS_EXPLAIN[a.status]}</T>
            {a.statusReason ? (
              <View style={{ backgroundColor: "rgba(255,255,255,0.1)", borderRadius: 14, padding: 14 }}>
                <T variant="small" tone="rgba(255,255,255,0.6)">ملاحظة فريق التحقق</T>
                <T tone={color.paper}>{a.statusReason}</T>
              </View>
            ) : null}
          </Animated.View>

          {a.status === "approved" && config.approvedPanel ? <config.approvedPanel /> : null}

          {a.canUpload ? <Upload account={a} token={token!} portal={config.portal} onDone={load} /> : null}

          <Animated.View entering={FadeIn.delay(150)} style={{ gap: 14 }}>
            <T variant="head">مسار الطلب</T>
            <SeamTimeline items={a.history.map((h) => ({ title: STATUS_LABEL[h.to], body: h.reason, at: formatDate(h.at, true) }))} />
          </Animated.View>

          <Animated.View entering={FadeIn.delay(250)} style={{ gap: 10 }}>
            <T variant="head">المستندات المرفوعة</T>
            {a.documents.length === 0 ? <T variant="small">لا توجد مستندات بعد.</T> : null}
            {a.documents.map((d) => (
              <View key={d.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: color.seam }}>
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: color.linen, alignItems: "center", justifyContent: "center" }}>
                  <Icon name="doc" size={20} />
                </View>
                <View style={{ flex: 1 }}>
                  <T variant="label">{d.label}</T>
                  <T variant="small">{d.expiresOn ? `ينتهي في ${formatDate(d.expiresOn)}` : `رُفع في ${formatDate(d.createdAt)}`}</T>
                </View>
              </View>
            ))}
            <T variant="small">المستندات محفوظة في تخزين خاص، ولا يطّلع عليها إلا فريق التحقق.</T>
          </Animated.View>
          <Button label="تسجيل الخروج" variant="secondary" block onPress={signOut} />
        </>
      ) : !error ? (
        <View style={{ gap: 14 }}>
          {[190, 120, 120].map((h, i) => (
            <View key={i} style={{ height: h, borderRadius: radius.card, backgroundColor: color.linen }} />
          ))}
        </View>
      ) : null}
    </Screen>
  );
}
