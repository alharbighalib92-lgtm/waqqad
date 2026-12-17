import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, TextInput, View } from "react-native";
import { Redirect } from "expo-router";
import Animated, { FadeIn, useAnimatedStyle, useReducedMotion, withTiming } from "react-native-reanimated";
import { Button, Icon, Notice, OptionIcon, Screen, T, color, font, radius } from "@fasily/ui";
import { api, PART_LABEL, riyalsText, useSession, type CatalogOption, type OptionPart } from "@fasily/api";
import { TopBar } from "../../components/TopBar";

const PARTS: OptionPart[] = ["collar", "chest", "pocket", "sleeve"];
type Pick = { offered: boolean; extra: string };

function Tile({ o, pick, onToggle, onExtra }: { o: CatalogOption; pick: Pick; onToggle: () => void; onExtra: (v: string) => void }) {
  const reduced = useReducedMotion();
  const ring = useAnimatedStyle(() => ({
    borderColor: withTiming(pick.offered ? color.ink : color.seam, { duration: reduced ? 0 : 180 }),
    borderWidth: pick.offered ? 2 : 1,
  }));
  return (
    <Animated.View style={[{ width: "48%", borderRadius: radius.card, backgroundColor: color.paper, overflow: "hidden" }, ring]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: pick.offered }}
        accessibilityLabel={`${PART_LABEL[o.part]} ${o.name}`}
        onPress={onToggle}
        style={({ pressed }) => ({ alignItems: "center", gap: 6, paddingTop: 16, paddingBottom: 12, paddingHorizontal: 8, transform: [{ scale: pressed ? 0.97 : 1 }] })}
      >
        <OptionIcon code={o.code} size={64} tone={pick.offered ? color.ink : color.thread} />
        <T variant="label" center tone={pick.offered ? color.ink : color.thread}>
          {o.name}
        </T>
        {pick.offered ? (
          <Animated.View entering={reduced ? undefined : FadeIn} style={{ position: "absolute", top: 10, right: 10, width: 22, height: 22, borderRadius: 11, backgroundColor: color.ink, alignItems: "center", justifyContent: "center" }}>
            <Icon name="check" size={14} tone={color.paper} />
          </Animated.View>
        ) : null}
      </Pressable>
      {pick.offered ? (
        <Animated.View entering={reduced ? undefined : FadeIn} style={{ flexDirection: "row", alignItems: "center", gap: 6, marginHorizontal: 10, marginBottom: 10, paddingHorizontal: 10, height: 38, borderRadius: 12, backgroundColor: color.linen }}>
          <T variant="small">إضافة</T>
          <TextInput
            value={pick.extra}
            onChangeText={onExtra}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={color.chalk}
            accessibilityLabel={`السعر الإضافي لـ ${o.name}`}
            style={[{ flex: 1, minWidth: 0, width: 0, fontFamily: font.bodySemi, fontSize: 15, color: color.ink, textAlign: "center", writingDirection: "ltr", padding: 0 }, Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null]}
          />
          <T variant="small">ر.س</T>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

export default function Options() {
  const { token, ready } = useSession();
  const [options, setOptions] = useState<CatalogOption[] | null>(null);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    api.store(token).catalog().then((r) => {
      if (!r.ok) return setMsg({ tone: "error", text: r.error });
      setOptions(r.data.options);
      setPicks(Object.fromEntries(r.data.options.map((o) => [o.code, { offered: o.offered, extra: o.offered && o.extra ? riyalsText(o.extra) : "" }])));
    });
  }, [token]);

  const count = useMemo(() => Object.values(picks).filter((p) => p.offered).length, [picks]);
  if (ready && !token) return <Redirect href="/" />;

  const save = async () => {
    if (!token) return;
    setBusy(true);
    setMsg(null);
    const chosen = Object.entries(picks)
      .filter(([, p]) => p.offered)
      .map(([code, p]) => ({ code, extra: p.extra.trim() || "0" }));
    const r = await api.store(token).setOptions(chosen);
    setBusy(false);
    setMsg(r.ok ? { tone: "success", text: "حُفظت خيارات التفصيل." } : { tone: "error", text: r.error });
  };

  return (
    <Screen>
      <TopBar title="خيارات التفصيل" />
      <T variant="small">اختر ما يقدّمه متجرك. السعر الإضافي يُضاف إلى سعر القماش، واتركه فارغاً إن كان الخيار بلا إضافة.</T>
      {options === null && !msg ? <View style={{ height: 240, borderRadius: radius.card, backgroundColor: color.linen }} /> : null}
      {options
        ? PARTS.map((part) => (
            <View key={part} style={{ gap: 10 }}>
              <T variant="head">{PART_LABEL[part]}</T>
              <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 }}>
                {options
                  .filter((o) => o.part === part)
                  .map((o) => (
                    <Tile
                      key={o.code}
                      o={o}
                      pick={picks[o.code] ?? { offered: false, extra: "" }}
                      onToggle={() => setPicks((s) => ({ ...s, [o.code]: { ...s[o.code], offered: !s[o.code]?.offered } }))}
                      onExtra={(v) => setPicks((s) => ({ ...s, [o.code]: { ...s[o.code], extra: v } }))}
                    />
                  ))}
              </View>
            </View>
          ))
        : null}
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      {options ? <Button label={`حفظ الخيارات (${count})`} block loading={busy} onPress={save} testID="save-options" /> : null}
    </Screen>
  );
}
