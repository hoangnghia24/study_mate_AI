"use client";

import { FormEvent, useState } from "react";
import { api, ApiError, errorText, User } from "@/lib/api";
import { useAuth } from "./AuthProvider";
import { PasswordInput } from "./PasswordInput";
import { useToast } from "./ToastProvider";

type Setup = { secret: string; uri: string; qr: string };

/** Bật, tắt xác thực hai bước. Các bước bật: mật khẩu → quét QR và nhập mã → lưu mã khôi phục. */
export function TwoFactorCard() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  function close() {
    setOpen(false);
    setSetup(null);
    setPassword("");
    setCode("");
    setErrors({});
  }

  const submit = (action: () => Promise<void>) => async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await action();
    } catch (e) {
      setErrors(e instanceof ApiError && e.details ? e.details : { form: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  async function start() {
    const { data } = await api<{ secret: string; uri: string }>("/auth/2fa/setup", { method: "POST", body: { password } });
    const { toDataURL } = await import("qrcode");
    setSetup({ ...data, qr: await toDataURL(data.uri, { width: 200, margin: 1 }) });
    setPassword("");
  }

  async function enable() {
    const { data } = await api<{ recoveryCodes: string[]; user: User }>("/auth/2fa/enable", { method: "POST", body: { code } });
    close();
    setRecoveryCodes(data.recoveryCodes);
    setUser(data.user);
  }

  async function disable() {
    const { data } = await api<User>("/auth/2fa/disable", { method: "POST", body: { password, code } });
    close();
    setUser(data);
    toast("Đã tắt xác thực hai bước.");
  }

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(recoveryCodes!.join("\n"));
      toast("Đã sao chép mã khôi phục.");
    } catch {
      toast("Trình duyệt không cho sao chép, hãy bôi đen các mã và sao chép.", "error");
    }
  }

  if (!user) return null;

  const codeInput = (label: string) => (
    <label className="block text-sm font-medium">
      {label}
      <input className="input mt-1" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" maxLength={14} required />
      {errors.code && <span className="mt-1 block text-xs text-danger">{errors.code}</span>}
    </label>
  );
  const buttons = (label: string) => (
    <>
      {errors.form && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{errors.form}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>{busy ? "Đang xử lý..." : label}</button>
        <button type="button" className="btn-outline" onClick={close}>Hủy</button>
      </div>
    </>
  );

  return (
    <section className="card p-6">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="font-semibold">Xác thực hai bước</h2>
        <span className={`badge ${user.twoFactor ? "bg-primary-soft text-primary" : "bg-canvas text-muted"}`}>{user.twoFactor ? "Đang bật" : "Đang tắt"}</span>
      </div>
      <p className="mb-4 text-sm text-muted">
        Ngoài mật khẩu, đăng nhập cần thêm mã 6 số từ ứng dụng trên điện thoại (Google Authenticator, Microsoft Authenticator...). Lộ mật khẩu thì người khác vẫn không vào được.
      </p>

      {recoveryCodes ? (
        <div className="space-y-3">
          <p className="text-sm font-medium">Lưu lại các mã khôi phục này. Mỗi mã dùng được một lần khi bạn mất điện thoại, và chỉ hiện ở đây một lần.</p>
          <ul className="grid grid-cols-2 gap-1 rounded-lg bg-canvas p-3 text-center font-mono text-sm">
            {recoveryCodes.map((c) => <li key={c}>{c}</li>)}
          </ul>
          <div className="flex gap-2">
            <button className="btn-outline" onClick={copyCodes}>Sao chép</button>
            <button className="btn-primary" onClick={() => setRecoveryCodes(null)}>Tôi đã lưu</button>
          </div>
        </div>
      ) : !open ? (
        <button className={user.twoFactor ? "btn-outline" : "btn-primary"} onClick={() => setOpen(true)}>
          {user.twoFactor ? "Tắt xác thực hai bước" : "Bật xác thực hai bước"}
        </button>
      ) : user.twoFactor ? (
        <form onSubmit={submit(disable)} className="space-y-4">
          <PasswordInput label="Mật khẩu hiện tại" value={password} onChange={setPassword} error={errors.password} />
          {codeInput("Mã 6 số hoặc mã khôi phục")}
          {buttons("Tắt")}
        </form>
      ) : setup ? (
        <form onSubmit={submit(enable)} className="space-y-4">
          <p className="text-sm">Quét mã QR bằng ứng dụng xác thực, rồi nhập mã 6 số ứng dụng hiện ra.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt="Mã QR để thêm StudyMate vào ứng dụng xác thực" width={200} height={200} className="mx-auto" />
          <p className="text-xs text-muted">Không quét được thì nhập khóa này vào ứng dụng: <span className="font-mono text-ink wrap-anywhere">{setup.secret}</span></p>
          {codeInput("Mã 6 số")}
          {buttons("Xác nhận")}
        </form>
      ) : (
        <form onSubmit={submit(start)} className="space-y-4">
          <PasswordInput label="Nhập mật khẩu để tiếp tục" value={password} onChange={setPassword} error={errors.password} />
          {buttons("Tiếp tục")}
        </form>
      )}
    </section>
  );
}
