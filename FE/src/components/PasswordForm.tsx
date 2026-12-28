"use client";

import { FormEvent, useState } from "react";
import { ApiError, errorText } from "@/lib/api";

/** Ô nhập mật khẩu mới hai lần, dùng cho đổi mật khẩu (có hỏi mật khẩu cũ) và đặt lại mật khẩu. */
export function PasswordForm({ askCurrent = false, button, onSubmit }: {
  askCurrent?: boolean;
  button: string;
  onSubmit: (password: string, current: string) => Promise<void>;
}) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== again) return setErrors({ again: "Hai lần nhập mật khẩu mới không giống nhau." });
    setBusy(true);
    setErrors({});
    try {
      await onSubmit(password, current);
      setCurrent("");
      setPassword("");
      setAgain("");
    } catch (e) {
      setErrors(e instanceof ApiError && e.details ? e.details : { form: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  const field = (label: string, value: string, set: (v: string) => void, error: string | undefined, autoComplete: string) => (
    <label className="block text-sm font-medium">
      {label}
      <input className="input mt-1" type="password" value={value} onChange={(e) => set(e.target.value)} autoComplete={autoComplete} required />
      {error && <span className="mt-1 block text-xs text-danger">{error}</span>}
    </label>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      {askCurrent && field("Mật khẩu hiện tại", current, setCurrent, errors.currentPassword, "current-password")}
      {field("Mật khẩu mới (từ 6 ký tự)", password, setPassword, errors.newPassword ?? errors.password, "new-password")}
      {field("Nhập lại mật khẩu mới", again, setAgain, errors.again, "new-password")}
      {errors.form && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{errors.form}</p>}
      <button className="btn-primary" disabled={busy}>{busy ? "Đang lưu..." : button}</button>
    </form>
  );
}
