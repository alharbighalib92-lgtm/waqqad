import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { api } from "./client";

/** The session token lives in the device keychain (SecureStore); the web preview uses localStorage. */
const store = {
  get: (k: string): Promise<string | null> => (Platform.OS === "web" ? Promise.resolve(globalThis.localStorage?.getItem(k) ?? null) : SecureStore.getItemAsync(k)),
  set: (k: string, v: string): Promise<void> => (Platform.OS === "web" ? Promise.resolve(globalThis.localStorage?.setItem(k, v)) : SecureStore.setItemAsync(k, v)),
  clear: (k: string): Promise<void> => (Platform.OS === "web" ? Promise.resolve(globalThis.localStorage?.removeItem(k)) : SecureStore.deleteItemAsync(k)),
};

type Session = { token: string | null; ready: boolean; signIn: (t: string) => Promise<void>; signOut: () => Promise<void> };
const Ctx = createContext<Session>({ token: null, ready: false, signIn: async () => {}, signOut: async () => {} });

export function SessionProvider({ storageKey, children }: { storageKey: string; children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    store.get(storageKey).then((t) => {
      setToken(t);
      setReady(true);
    });
  }, [storageKey]);
  const signIn = useCallback(
    async (t: string) => {
      await store.set(storageKey, t);
      setToken(t);
    },
    [storageKey],
  );
  const signOut = useCallback(async () => {
    if (token) await api.logout(token);
    await store.clear(storageKey);
    setToken(null);
  }, [storageKey, token]);
  const value = useMemo(() => ({ token, ready, signIn, signOut }), [token, ready, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx);
