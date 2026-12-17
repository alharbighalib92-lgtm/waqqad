import { useEffect, useState } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Animated, { FadeInLeft, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { T } from "./Text";
import { color, font } from "./tokens";

/** A row of short dashes: the stitched seam, FASILY's signature line. */
function Stitches({ tone = color.seam, vertical }: { tone?: string; vertical?: boolean }) {
  const [len, setLen] = useState(0);
  const n = Math.max(0, Math.floor(len / 9));
  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setLen(vertical ? e.nativeEvent.layout.height : e.nativeEvent.layout.width)}
      style={[{ flexDirection: vertical ? "column" : "row", justifyContent: "space-between", overflow: "hidden" }, vertical ? { width: 2, flex: 1 } : { height: 2, flex: 1 }]}
    >
      {Array.from({ length: n }, (_, i) => (
        <View key={i} style={vertical ? { width: 2, height: 5, borderRadius: 1, backgroundColor: tone } : { height: 2, width: 5, borderRadius: 1, backgroundColor: tone }} />
      ))}
    </View>
  );
}

/** Step progress: the seam is sewn (inked) up to the current step, and the needle glides to the next one. */
export function SeamProgress({ steps, current, inverse }: { steps: string[]; current: number; inverse?: boolean }) {
  const reduced = useReducedMotion();
  const p = useSharedValue(0);
  const total = Math.max(1, steps.length - 1);
  useEffect(() => {
    p.value = reduced ? current / total : withTiming(current / total, { duration: 520 });
  }, [current, total, reduced, p]);
  const sewn = useAnimatedStyle(() => ({ width: `${p.value * 100}%` }));
  const ink = inverse ? color.paper : color.ink;
  return (
    <View accessibilityLabel={`الخطوة ${current + 1} من ${steps.length}: ${steps[current]}`} style={{ gap: 12 }}>
      <View style={{ height: 22, justifyContent: "center" }}>
        <View style={{ position: "absolute", left: 11, right: 11, top: 10, flexDirection: "row" }}>
          <Stitches tone={inverse ? "rgba(255,255,255,0.3)" : color.seam} />
        </View>
        <View style={{ position: "absolute", left: 11, right: 11, top: 10, height: 2, flexDirection: "row" }}>
          <Animated.View style={[{ height: 2, backgroundColor: ink, borderRadius: 1 }, sewn]} />
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          {steps.map((s, i) => (
            <Dot key={s} state={i < current ? "done" : i === current ? "current" : "todo"} inverse={inverse} />
          ))}
        </View>
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
        <T variant="head" tone={inverse ? color.paper : undefined}>{steps[current]}</T>
        <T variant="small" tone={inverse ? "rgba(255,255,255,0.6)" : undefined}>{`${current + 1} / ${steps.length}`}</T>
      </View>
    </View>
  );
}

function Dot({ state, inverse }: { state: "done" | "current" | "todo"; inverse?: boolean }) {
  const s = useSharedValue(state === "current" ? 1 : 0.7);
  useEffect(() => {
    s.value = withSpring(state === "current" ? 1 : 0.72, { damping: 12 });
  }, [state, s]);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  const ink = inverse ? color.paper : color.ink;
  const bg = inverse ? color.ink : color.paper;
  return (
    <Animated.View
      style={[
        { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
        state === "todo" ? { borderColor: inverse ? "rgba(255,255,255,0.3)" : color.seam, backgroundColor: bg } : { borderColor: ink, backgroundColor: state === "done" ? ink : bg },
        anim,
      ]}
    >
      {state === "current" ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ink }} /> : null}
    </Animated.View>
  );
}

/** Account history: each event hangs on the seam, sliding in one after another. */
export function SeamTimeline({ items }: { items: { title: string; body?: string | null; at: string }[] }) {
  return (
    <View>
      {items.map((it, i) => (
        <Animated.View key={i} entering={FadeInLeft.delay(120 + i * 90).duration(380)} style={{ flexDirection: "row", gap: 14 }}>
          <View style={{ alignItems: "center", width: 14 }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: color.ink, backgroundColor: i === items.length - 1 ? color.ink : color.paper, marginTop: 7 }} />
            {i < items.length - 1 ? <Stitches vertical tone={color.chalk} /> : null}
          </View>
          <View style={{ flex: 1, paddingBottom: i < items.length - 1 ? 20 : 0 }}>
            <T style={{ fontFamily: font.bodySemi }}>{it.title}</T>
            {it.body ? <T variant="small">{it.body}</T> : null}
            <T variant="small" tone={color.chalk}>{it.at}</T>
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

export { Stitches };
