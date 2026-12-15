"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, AuthResult, getToken, LOGGED_OUT_EVENT, setToken, User } from "@/lib/api";

type AuthContextValue = {
  /** undefined: đang kiểm tra token; null: chưa đăng nhập. */
  user: User | null | undefined;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  logout: () => void;
};

const AuthContext = createContext<AuthContextValue>({
  user: undefined,
  login: async () => { throw new Error("no provider"); },
  register: async () => { throw new Error("no provider"); },
  logout: () => {},
});

/** Lưu người dùng đang đăng nhập; token nằm trong localStorage. */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    if (!getToken()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUser(null);
      return;
    }
    api<User>("/auth/me").then((res) => setUser(res.data)).catch(() => {
      setToken(null);
      setUser(null);
    });
  }, []);

  // Backend báo token hết hạn hoặc tài khoản bị khóa → về trang đăng nhập.
  useEffect(() => {
    const onLoggedOut = () => setUser(null);
    window.addEventListener(LOGGED_OUT_EVENT, onLoggedOut);
    return () => window.removeEventListener(LOGGED_OUT_EVENT, onLoggedOut);
  }, []);

  const finish = useCallback((result: AuthResult) => {
    setToken(result.token);
    setUser(result.user);
    return result.user;
  }, []);

  const login = useCallback(
    async (email: string, password: string) =>
      finish((await api<AuthResult>("/auth/login", { method: "POST", body: { email, password } })).data),
    [finish],
  );

  const register = useCallback(
    async (name: string, email: string, password: string) =>
      finish((await api<AuthResult>("/auth/register", { method: "POST", body: { name, email, password } })).data),
    [finish],
  );

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  return <AuthContext.Provider value={{ user, login, register, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
