"use client";

import { FormEvent, ReactNode, useState } from "react";
import { ApiError, errorText } from "@/lib/api";

/** Ô nhập mã xác minh, dùng khi đăng ký (mã qua email) và đăng nhập hai bước. */
export function CodeForm({ title, hint, button, onSubmit, children }: {
  title: string;
  hint: ReactNode;
  button: string;
  onSubmit: (code: string) => Promise<void>;
  children?: ReactNode;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit(code.trim());
    } catch (e) {
      setError(e instanceof ApiError && e.details?.code ? e.details.code : errorText(e));
      setCode("");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4 p-6">
      <div>
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="mt-1 text-sm text-muted wrap-anywhere">{hint}</p>
      </div>
      <label className="block text-sm font-medium">
        Mã xác minh
        <input
          className="input mt-1 text-center text-lg tracking-widest"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="one-time-code"
          maxLength={14}
          autoFocus
          required
        />
      </label>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Đang kiểm tra..." : button}</button>
      {children}
    </form>
  );
}
