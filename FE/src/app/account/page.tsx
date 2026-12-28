"use client";

import { FormEvent, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { PasswordForm } from "@/components/PasswordForm";
import { SessionsCard } from "@/components/SessionsCard";
import { useToast } from "@/components/ToastProvider";
import { TwoFactorCard } from "@/components/TwoFactorCard";
import { api, ApiError, AuthResult, errorText, formatDate, User } from "@/lib/api";

/** Hồ sơ: họ tên, mật khẩu, xác thực hai bước và các thiết bị đang đăng nhập. */
export default function AccountPage() {
  const { user, setUser, applySession } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? "");
  const [error, setError] = useState("");
  const [sessionsKey, setSessionsKey] = useState(0);

  async function saveName(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      setUser((await api<User>("/auth/me", { method: "PATCH", body: { name } })).data);
      toast("Đã lưu họ tên.");
    } catch (e) {
      setError(e instanceof ApiError && e.details?.name ? e.details.name : errorText(e));
    }
  }

  async function changePassword(newPassword: string, currentPassword: string) {
    const res = await api<AuthResult>("/auth/change-password", { method: "POST", body: { currentPassword, newPassword } });
    applySession(res.data);
    setSessionsKey((key) => key + 1);
    toast("Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.");
  }

  if (!user) return null;
  return (
    <div>
      <h1 className="text-3xl font-bold">Hồ sơ của bạn</h1>
      <p className="mb-6 mt-1 text-sm text-muted wrap-anywhere">{user.email} · Tham gia từ {formatDate(user.createdAt)}</p>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
        <form onSubmit={saveName} className="card space-y-4 p-6">
          <h2 className="font-semibold">Thông tin</h2>
          <label className="block text-sm font-medium">
            Họ tên
            <input className="input mt-1" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            {error && <span className="mt-1 block text-xs text-danger">{error}</span>}
          </label>
          <button className="btn-primary" disabled={name.trim() === user.name}>Lưu họ tên</button>
        </form>
        <TwoFactorCard />
        </div>

        <div className="space-y-6">
        <section className="card p-6">
          <h2 className="mb-1 font-semibold">Đổi mật khẩu</h2>
          <p className="mb-4 text-sm text-muted">Sau khi đổi, các thiết bị khác đang đăng nhập sẽ bị đăng xuất.</p>
          <PasswordForm askCurrent button="Đổi mật khẩu" onSubmit={changePassword} />
        </section>
        {/* Đổi mật khẩu làm mới token: tải lại danh sách vì các thiết bị khác đã bị đăng xuất. */}
        <SessionsCard key={sessionsKey} />
        </div>
      </div>
    </div>
  );
}
