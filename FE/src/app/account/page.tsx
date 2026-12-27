"use client";

import { FormEvent, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { PasswordForm } from "@/components/PasswordForm";
import { useToast } from "@/components/ToastProvider";
import { api, ApiError, AuthResult, errorText, formatDate, User } from "@/lib/api";

/** Hồ sơ: đổi họ tên và mật khẩu. */
export default function AccountPage() {
  const { user, setUser, applySession } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? "");
  const [error, setError] = useState("");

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
    toast("Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.");
  }

  if (!user) return null;
  return (
    <div>
      <h1 className="text-3xl font-bold">Hồ sơ của bạn</h1>
      <p className="mb-6 mt-1 text-sm text-muted wrap-anywhere">{user.email} · Tham gia từ {formatDate(user.createdAt)}</p>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <form onSubmit={saveName} className="card space-y-4 p-6">
          <h2 className="font-semibold">Thông tin</h2>
          <label className="block text-sm font-medium">
            Họ tên
            <input className="input mt-1" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            {error && <span className="mt-1 block text-xs text-danger">{error}</span>}
          </label>
          <button className="btn-primary" disabled={name.trim() === user.name}>Lưu họ tên</button>
        </form>

        <section className="card p-6">
          <h2 className="mb-1 font-semibold">Đổi mật khẩu</h2>
          <p className="mb-4 text-sm text-muted">Sau khi đổi, các thiết bị khác đang đăng nhập sẽ bị đăng xuất.</p>
          <PasswordForm askCurrent button="Đổi mật khẩu" onSubmit={changePassword} />
        </section>
      </div>
    </div>
  );
}
