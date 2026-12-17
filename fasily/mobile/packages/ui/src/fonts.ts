import { useFonts } from "expo-font";
import { NotoKufiArabic_600SemiBold, NotoKufiArabic_700Bold } from "@expo-google-fonts/noto-kufi-arabic";
import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
} from "@expo-google-fonts/ibm-plex-sans-arabic";

/** Loads the two FASILY typefaces: Noto Kufi Arabic for display, IBM Plex Sans Arabic for text. */
export function useFasilyFonts(): boolean {
  const [loaded, error] = useFonts({
    NotoKufiArabic_600SemiBold,
    NotoKufiArabic_700Bold,
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexSansArabic_700Bold,
  });
  // A font failure must not leave the app blank: fall back to system fonts.
  return loaded || !!error;
}
