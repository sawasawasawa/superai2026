// Tiny auth layer. There is no server-side auth for upload (the S3 PUT is authorized by the
// bundled IAM creds), so this login is a client-side gate that (a) picks WHICH of the 4 users
// is recording, which becomes the S3 key prefix recordings/{userId}/..., and (b) keeps the
// chosen identity sticky across app restarts. Same user/password pairs as the web BUAYA_USERS.
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CONFIG } from "../config";

const STORAGE_KEY = "buaya_userId";

type AuthValue = {
  userId: string | null;
  ready: boolean;
  login: (username: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  // Restore a previously signed-in identity (only if it is still a known user).
  useEffect(() => {
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(STORAGE_KEY);
        if (saved && CONFIG.users[saved] !== undefined) setUserId(saved);
      } catch {
        // ignore; user just signs in again
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const u = username.trim();
    const expected = CONFIG.users[u];
    if (expected === undefined || expected !== password) return false;
    setUserId(u);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, u);
    } catch {
      // non-fatal: identity still set for this session
    }
    return true;
  }, []);

  const logout = useCallback(async () => {
    setUserId(null);
    try {
      await AsyncStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ userId, ready, login, logout }),
    [userId, ready, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
