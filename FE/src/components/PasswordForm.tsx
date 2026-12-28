"use client";

import { FormEvent, useState } from "react";
import { ApiError, errorText } from "@/lib/api";
import { PasswordInput } from "./PasswordInput";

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

  return (
    <form onSubmit={submit} className="space-y-4">
      {askCurrent && <PasswordInput label="Mật khẩu hiện tại" value={current} onChange={setCurrent} error={errors.currentPassword} />}
      <PasswordInput label="Mật khẩu mới" value={password} onChange={setPassword} error={errors.newPassword ?? errors.password} isNew hint />
      <PasswordInput label="Nhập lại mật khẩu mới" value={again} onChange={setAgain} error={errors.again} isNew />
      {errors.form && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{errors.form}</p>}
      <button className="btn-primary" disabled={busy}>{busy ? "Đang lưu..." : button}</button>
    </form>
  );
}
