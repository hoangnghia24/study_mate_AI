"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, ApiError, AuthResult, errorText, getToken, LOGGED_OUT_EVENT, ROLE_CHECK_EVENT, setToken, TOKEN_KEY, User } from "@/lib/api";

type AuthContextValue = {
  /** undefined: đang kiểm tra token; null: chưa đăng nhập. */
  user: User | null | undefined;
  /** Không kiểm tra được phiên đăng nhập (mất mạng, máy chủ lỗi): vẫn giữ token để thử lại. */
  sessionError: string;
  retrySession: () => void;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  logout: () => void;
  /** Dùng token mới sau khi đổi hoặc đặt lại mật khẩu. */
  applySession: (result: AuthResult) => void;
  setUser: (user: User) => void;
};

const AuthContext = createContext<AuthContextValue>({
  user: undefined,
  sessionError: "",
  retrySession: () => {},
  login: async () => { throw new Error("no provider"); },
  register: async () => { throw new Error("no provider"); },
  logout: () => {},
  applySession: () => {},
  setUser: () => {},
});

/** Lưu người dùng đang đăng nhập; token nằm trong localStorage. */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);

  const [sessionError, setSessionError] = useState("");

  const checkSession = useCallback(() => {
    setSessionError("");
    if (!getToken()) {
      setUser(null);
      return;
    }
    api<User>("/auth/me").then((res) => setUser(res.data)).catch((e) => {
      // Token hỏng/hết hạn hoặc bị khóa: api() đã xóa token. Lỗi khác (mất mạng...) thì không được đăng xuất.
      if (e instanceof ApiError && (e.code === "UNAUTHORIZED" || e.code === "ACCOUNT_LOCKED")) setUser(null);
      else setSessionError(errorText(e));
    });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    checkSession();
  }, [checkSession]);

  // Đăng xuất hoặc đăng nhập ở tab khác thì tab này đổi theo.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== TOKEN_KEY) return;
      if (getToken()) window.location.reload();
      else setUser(null);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Backend báo token hết hạn hoặc tài khoản bị khóa → về trang đăng nhập.
  useEffect(() => {
    const onLoggedOut = () => setUser(null);
    // Quyền bị đổi khi đang đăng nhập (được cấp/bỏ quyền quản trị): tải lại để chuyển đúng giao diện.
    const onRoleCheck = () => {
      api<User>("/auth/me").then((res) => setUser((old) => (old?.role === res.data.role ? old : res.data))).catch(() => {});
    };
    window.addEventListener(LOGGED_OUT_EVENT, onLoggedOut);
    window.addEventListener(ROLE_CHECK_EVENT, onRoleCheck);
    return () => {
      window.removeEventListener(LOGGED_OUT_EVENT, onLoggedOut);
      window.removeEventListener(ROLE_CHECK_EVENT, onRoleCheck);
    };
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

  return <AuthContext.Provider value={{ user, sessionError, retrySession: checkSession, login, register, logout, applySession: finish, setUser }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
