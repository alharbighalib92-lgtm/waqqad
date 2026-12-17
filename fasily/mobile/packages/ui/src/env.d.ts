// Expo inlines EXPO_PUBLIC_* variables at build time; this declares them for the type checker.
declare const process: { env: { EXPO_PUBLIC_APP_ENV?: string; EXPO_PUBLIC_API_URL?: string } };
