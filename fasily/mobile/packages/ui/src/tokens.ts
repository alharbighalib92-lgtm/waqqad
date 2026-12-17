/** FASILY design tokens (D8): black and white, cool greys, no gold. Shared by all three apps. */
export const color = {
  ink: "#000000",
  paper: "#ffffff",
  linen: "#f4f4f5",
  linenDeep: "#e8e8ea",
  thread: "#6b6b70",
  seam: "#dcdcdf",
  chalk: "#a1a1a6",
  alert: "#b3261e",
  alertSoft: "#fbeceb",
  ok: "#1d6b43",
  okSoft: "#e8f3ec",
  okOnInk: "#7fd1a2",
  alertOnInk: "#ff8a80",
  inkSoft: "#1c1c1e",
} as const;

export const font = {
  display: "NotoKufiArabic_700Bold",
  displaySemi: "NotoKufiArabic_600SemiBold",
  body: "IBMPlexSansArabic_400Regular",
  bodyMedium: "IBMPlexSansArabic_500Medium",
  bodySemi: "IBMPlexSansArabic_600SemiBold",
  bodyBold: "IBMPlexSansArabic_700Bold",
} as const;

export const radius = { field: 14, card: 22, pill: 999 } as const;
export const space = (n: number) => n * 4;
