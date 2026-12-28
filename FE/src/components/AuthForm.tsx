"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { ApiError, errorText } from "@/lib/api";
import { useAuth } from "./AuthProvider";

export function AuthLogo() {
  return (
    <div className="mb-6 flex items-center justify-center gap-2">
      <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-white">📖</span>
      <span>
        <span className="block text-lg font-bold leading-tight">StudyMate</span>
        <span className="block text-[10px] uppercase tracking-wide text-muted">AI Study Space</span>
      </span>
    </div>
  );
}

/** Form đăng nhập / đăng ký dùng chung. Đăng nhập xong AppShell tự chuyển trang theo quyền. */
export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { login, register } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const isRegister = mode === "register";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setFieldErrors({});
    try {
      if (isRegister) await register(name.trim(), email.trim(), password);
      else await login(email.trim(), password);
    } catch (e) {
      if (e instanceof ApiError && e.details) setFieldErrors(e.details);
      else setError(errorText(e));
      setBusy(false);
    }
  }

  const field = (key: string) => fieldErrors[key] && <p className="mt-1 text-xs text-danger">{fieldErrors[key]}</p>;

  return (
    <div className="w-full max-w-sm">
      <AuthLogo />
      <form onSubmit={submit} className="card space-y-4 p-6">
        <div>
          <h1 className="text-xl font-bold">{isRegister ? "Tạo tài khoản" : "Đăng nhập"}</h1>
          <p className="mt-1 text-sm text-muted">
            {isRegister ? "Mỗi tài khoản có ghi chú và quiz riêng." : "Chào mừng bạn quay lại."}
          </p>
        </div>
        {isRegister && (
          <label className="block text-sm font-medium">
            Họ tên
            <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            {field("name")}
          </label>
        )}
        <label className="block text-sm font-medium">
          Email
          <input className="input mt-1" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          {field("email")}
        </label>
        <label className="block text-sm font-medium">
          Mật khẩu
          <input
            className="input mt-1"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={isRegister ? "new-password" : "current-password"}
            minLength={isRegister ? 6 : undefined}
            required
          />
          {field("password")}
        </label>
        {!isRegister && (
          <Link href="/forgot-password" className="block text-right text-sm text-primary hover:underline">Quên mật khẩu?</Link>
        )}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? "Đang xử lý..." : isRegister ? "Đăng ký" : "Đăng nhập"}
        </button>
        <p className="text-center text-sm text-muted">
          {isRegister ? "Đã có tài khoản? " : "Chưa có tài khoản? "}
          <Link href={isRegister ? "/login" : "/register"} className="font-semibold text-primary">
            {isRegister ? "Đăng nhập" : "Đăng ký"}
          </Link>
        </p>
      </form>
    </div>
  );
}
