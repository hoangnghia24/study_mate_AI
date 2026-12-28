"use client";

import { api, AuthResult } from "@/lib/api";
import { AuthLogo } from "./AuthForm";
import { CodeForm } from "./CodeForm";

/** Bước hai khi đăng nhập hoặc sau khi đặt lại mật khẩu. */
export function TwoFactorForm({ challenge, onDone, onBack }: {
  challenge: string;
  onDone: (result: AuthResult) => void;
  onBack: () => void;
}) {
  return (
    <div className="w-full max-w-sm">
      <AuthLogo />
      <CodeForm
        title="Xác thực hai bước"
        hint="Nhập mã 6 số trong ứng dụng xác thực. Mất điện thoại thì nhập một mã khôi phục."
        button="Đăng nhập"
        onSubmit={async (code) => onDone((await api<AuthResult>("/auth/login/2fa", { method: "POST", body: { challenge, code } })).data)}
      >
        <button type="button" onClick={onBack} className="w-full text-center text-sm font-semibold text-primary">← Về trang đăng nhập</button>
      </CodeForm>
    </div>
  );
}
