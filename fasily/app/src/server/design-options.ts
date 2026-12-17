/**
 * The tailoring options a store can offer (owner's references, fasily/design/references/owner-2026-12-17).
 * Platform data: stores pick from this list and set an extra price; codes are stable, names are what customers read.
 */
export type OptionPart = "collar" | "chest" | "pocket" | "sleeve";
export type DesignOption = { code: string; part: OptionPart; name: string };

const SHAPES = [
  ["round", "دائري"],
  ["triangle", "مثلث"],
  ["square", "مربع"],
] as const;

const chest: DesignOption[] = SHAPES.flatMap(([s, ar]) => [
  { code: `chest_${s}`, part: "chest" as const, name: ar },
  { code: `chest_${s}_hidden`, part: "chest" as const, name: `${ar} مخفي` },
  { code: `chest_${s}_zip`, part: "chest" as const, name: `${ar} سحاب` },
  { code: `chest_${s}_zip_hidden`, part: "chest" as const, name: `${ar} سحاب مخفي` },
]);

const pocket: DesignOption[] = (
  [
    ["round", "دائري"],
    ["square", "مربع"],
    ["bevel", "مشطوف"],
    ["hidden", "مخفي"],
  ] as const
).flatMap(([s, ar]) => [
  { code: `pocket_${s}`, part: "pocket" as const, name: ar },
  { code: `pocket_${s}_pen`, part: "pocket" as const, name: `${ar} جيب قلم` },
]);

export const DESIGN_OPTIONS: readonly DesignOption[] = [
  { code: "collar_regular", part: "collar", name: "عادي" },
  { code: "collar_regular_hidden", part: "collar", name: "عادي مخفي" },
  ...chest,
  ...pocket,
  { code: "sleeve_plain", part: "sleeve", name: "سادة" },
  { code: "sleeve_cuff", part: "sleeve", name: "كبك" },
];

export const OPTION_BY_CODE = new Map(DESIGN_OPTIONS.map((o) => [o.code, o]));
