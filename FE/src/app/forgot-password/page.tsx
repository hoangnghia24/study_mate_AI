"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { AuthLogo } from "@/components/AuthForm";
import { api, ApiError, errorText } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  // null: chưa gửi; true: link gửi qua email; false: quản trị viên sẽ gửi link.
  const [byEmail, setByEmail] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setByEmail((await api<{ byEmail: boolean }>("/auth/forgot-password", { method: "POST", body: { email: email.trim() } })).data.byEmail);
    } catch (e) {
      setError(e instanceof ApiError && e.details?.email ? e.details.email : errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-sm">
      <AuthLogo />
      <div className="card space-y-4 p-6">
        <h1 className="text-xl font-bold">Quên mật khẩu</h1>
        {byEmail === null ? (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm text-muted">Nhập email bạn đã dùng để đăng ký.</p>
            <label className="block text-sm font-medium">
              Email
              <input className="input mt-1" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </label>
            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
            <button className="btn-primary w-full" disabled={busy}>{busy ? "Đang gửi..." : "Yêu cầu đặt lại mật khẩu"}</button>
          </form>
        ) : (
          <p className="rounded-lg bg-primary-soft px-3 py-2 text-sm">
            {byEmail
              ? "Nếu email này đã đăng ký, bạn sẽ nhận được link đặt lại mật khẩu trong ít phút. Link có hạn 1 giờ."
              : "Nếu email này đã đăng ký, quản trị viên đã nhận được yêu cầu. Hãy liên hệ quản trị viên để lấy link đặt lại mật khẩu."}
          </p>
        )}
        <Link href="/login" className="block text-center text-sm font-semibold text-primary">← Về trang đăng nhập</Link>
      </div>
    </div>
  );
}
