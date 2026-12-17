import { useEffect } from "react";
import { View } from "react-native";
import Svg, { Line, Rect, Text as SvgText } from "react-native-svg";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { color, font } from "@fasily/ui";

const W = 300;
const H = 64;
const PAD = 20;

/** A tailor's tape measure that unrolls once across the screen: the Mufassal app's mark. `inverse` = a white tape, for ink backgrounds. */
export function TapeMark({ inverse, delay = 300 }: { inverse?: boolean; delay?: number }) {
  const reduced = useReducedMotion();
  const w = useSharedValue(reduced ? W : 0);
  useEffect(() => {
    if (!reduced) w.value = withDelay(delay, withTiming(W, { duration: 1500, easing: Easing.out(Easing.cubic) }));
  }, [reduced, delay, w]);
  const mask = useAnimatedStyle(() => ({ width: w.value }));
  const fg = inverse ? color.ink : color.paper;
  const bg = inverse ? color.paper : color.ink;
  const ticks = Array.from({ length: 61 }, (_, i) => i);
  return (
    <View style={{ alignItems: "center", paddingVertical: 24 }} accessible={false}>
      <View style={{ width: W, height: H, direction: "ltr" }}>
        <Animated.View style={[{ height: H, overflow: "hidden", borderRadius: 6 }, mask]}>
          <Svg width={W} height={H}>
            <Rect x={0} y={0} width={W} height={H} rx={6} fill={bg} />
            {ticks.map((i) => {
              const x = PAD + i * ((W - 2 * PAD) / 60);
              const long = i % 10 === 0;
              const mid = i % 5 === 0;
              return <Line key={i} x1={x} x2={x} y1={0} y2={long ? 26 : mid ? 18 : 11} stroke={fg} strokeWidth={long ? 1.6 : 1} />;
            })}
            {[0, 10, 20, 30, 40, 50, 60].map((n, i) => (
              <SvgText key={n} x={PAD + i * ((W - 2 * PAD) / 6)} y={46} fill={fg} fontSize={13} fontFamily={font.bodySemi} textAnchor="middle">
                {String(n + 140)}
              </SvgText>
            ))}
          </Svg>
        </Animated.View>
      </View>
    </View>
  );
}
