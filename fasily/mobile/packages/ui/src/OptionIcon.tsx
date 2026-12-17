import Svg, { Circle, Line, Path, Rect } from "react-native-svg";
import { color } from "./tokens";

/**
 * Line drawings of the tailoring options, built from the option code so all 24 stay consistent
 * (redrawn from the owner's references: chest strips, pockets, sleeves, collars).
 */
export function OptionIcon({ code, size = 56, tone = color.ink }: { code: string; size?: number; tone?: string }) {
  const sw = 1.6;
  const common = { stroke: tone, strokeWidth: sw, fill: "none", strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      {code.startsWith("chest_") ? <Chest code={code} p={common} tone={tone} /> : null}
      {code.startsWith("pocket_") ? <Pocket code={code} p={common} /> : null}
      {code.startsWith("sleeve_") ? <Sleeve cuff={code === "sleeve_cuff"} p={common} tone={tone} /> : null}
      {code.startsWith("collar_") ? <Collar hidden={code.endsWith("_hidden")} p={common} tone={tone} /> : null}
    </Svg>
  );
}

type P = { stroke: string; strokeWidth: number; fill: string; strokeLinejoin: "round"; strokeLinecap: "round" };

function Chest({ code, p, tone }: { code: string; p: P; tone: string }) {
  const shape = code.includes("triangle") ? "triangle" : code.includes("square") ? "square" : "round";
  const zip = code.includes("_zip");
  const hidden = code.endsWith("_hidden");
  const x0 = 30, x1 = 40, top = 6, mid = 38;
  const bottom =
    shape === "square" ? `L${x1} 54 L${x0} 54 Z` : shape === "triangle" ? `L${x1} 52 L35 58 L${x0} 52 Z` : `L${x1} 52 A5 5 0 0 1 ${x0} 52 Z`;
  return (
    <>
      <Path d={`M${x0} ${top} L${x1} ${top} ${bottom}`} {...p} />
      <Line x1={x0} y1={mid} x2={x1} y2={mid} {...p} />
      {hidden ? null : [14, 22, 30].map((y) => <Circle key={y} cx={35} cy={y} r={1.6} stroke={tone} strokeWidth={1.2} fill="none" />)}
      {zip ? (
        <>
          <Rect x={21} y={6} width={5} height={7} rx={2} {...p} />
          <Line x1={23.5} y1={13} x2={23.5} y2={36} {...p} />
          {Array.from({ length: 11 }, (_, i) => (
            <Line key={i} x1={21.5} y1={15 + i * 2} x2={25.5} y2={15 + i * 2} stroke={tone} strokeWidth={0.9} />
          ))}
        </>
      ) : null}
    </>
  );
}

function Pocket({ code, p }: { code: string; p: P }) {
  const pen = code.endsWith("_pen");
  const shape = code.replace("pocket_", "").replace("_pen", "");
  const l = 16, r = 48, t = 20, flap = 28, b = 50;
  const body =
    shape === "hidden"
      ? null
      : shape === "square"
        ? `M${l} ${t} L${r} ${t} L${r} ${b} L${l} ${b} Z`
        : shape === "bevel"
          ? `M${l} ${t} L${r} ${t} L${r} ${b - 5} L${r - 5} ${b} L${l + 5} ${b} L${l} ${b - 5} Z`
          : `M${l} ${t} L${r} ${t} L${r} ${b - 8} Q${r} ${b} ${r - 8} ${b} L${l + 8} ${b} Q${l} ${b} ${l} ${b - 8} Z`;
  return (
    <>
      {body ? <Path d={body} {...p} /> : <Rect x={l} y={28} width={r - l} height={8} {...p} />}
      {body ? <Line x1={l} y1={flap} x2={r} y2={flap} {...p} /> : null}
      {pen ? <Path d={`M22 ${body ? t + 6 : 32} L22 ${body ? t - 6 : 22} Q24.5 ${body ? t - 11 : 17} 27 ${body ? t - 6 : 22} L27 ${body ? t : 28}`} {...p} /> : null}
    </>
  );
}

function Sleeve({ cuff, p, tone }: { cuff: boolean; p: P; tone: string }) {
  return (
    <>
      <Path d="M8 14 L38 24 L35 46 L8 40 Z" {...p} />
      <Path d="M38 24 L54 30 L50 52 L35 46" {...p} />
      {cuff ? (
        <>
          <Line x1={46} y1={28.5} x2={42.5} y2={49.8} {...p} />
          <Circle cx={48.5} cy={40} r={1.6} stroke={tone} strokeWidth={1.2} fill="none" />
        </>
      ) : null}
    </>
  );
}

function Collar({ hidden, p, tone }: { hidden: boolean; p: P; tone: string }) {
  return (
    <>
      <Path d="M12 24 Q32 14 52 24 L50 40 Q32 32 14 40 Z" {...p} />
      <Path d="M17 26 Q32 20 47 26" {...p} />
      <Path d="M29 35 L29 48 L35 48 L35 35" {...p} />
      {hidden ? null : [39, 44].map((y) => <Circle key={y} cx={32} cy={y} r={1.6} stroke={tone} strokeWidth={1.2} fill="none" />)}
    </>
  );
}
