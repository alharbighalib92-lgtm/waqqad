import Svg, { Circle, Path } from "react-native-svg";
import { color } from "./tokens";

export type IconName = "home" | "store" | "user" | "doc" | "back" | "check" | "upload" | "pin" | "scissors" | "tape" | "refresh";

/** Line icons drawn for FASILY: 1.8px strokes, round joins, 24px grid. */
export function Icon({ name, size = 24, tone = color.ink, strokeWidth = 1.8 }: { name: IconName; size?: number; tone?: string; strokeWidth?: number }) {
  const p = { fill: "none", stroke: tone, strokeWidth, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === "home" && <Path {...p} d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />}
      {name === "store" && (
        <>
          <Path {...p} d="M4 9.5h16l-1.5-5h-13z" />
          <Path {...p} d="M5 9.5V20h14V9.5M10 20v-5h4v5" />
        </>
      )}
      {name === "user" && (
        <>
          <Circle {...p} cx={12} cy={8.5} r={3.8} />
          <Path {...p} d="M4.5 20c1.2-3.6 4-5.4 7.5-5.4s6.3 1.8 7.5 5.4" />
        </>
      )}
      {name === "doc" && (
        <>
          <Path {...p} d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z" />
          <Path {...p} d="M14 3.5V8h4M9.5 12.5h5M9.5 16h5" />
        </>
      )}
      {name === "back" && <Path {...p} d="M9 5l7 7-7 7" />}
      {name === "check" && <Path {...p} d="M5 12.5l4.2 4.2L19 7" />}
      {name === "upload" && <Path {...p} d="M12 16V4.5M7.5 9 12 4.5 16.5 9M5 19.5h14" />}
      {name === "pin" && (
        <>
          <Path {...p} d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" />
          <Circle {...p} cx={12} cy={10} r={2.3} />
        </>
      )}
      {name === "scissors" && (
        <>
          <Circle {...p} cx={6.5} cy={17.5} r={2.5} />
          <Circle {...p} cx={17.5} cy={17.5} r={2.5} />
          <Path {...p} d="M8.3 15.7 18 4M15.7 15.7 6 4" />
        </>
      )}
      {name === "tape" && (
        <>
          <Circle {...p} cx={10} cy={11} r={6.5} />
          <Circle {...p} cx={10} cy={11} r={2} />
          <Path {...p} d="M10 17.5h10.5v-3M14 17.5v-1.8M17.5 17.5v-1.8" />
        </>
      )}
      {name === "refresh" && <Path {...p} d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" />}
    </Svg>
  );
}
