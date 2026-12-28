"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthLogo } from "@/components/AuthForm";
import { useAuth } from "@/components/AuthProvider";
import { PasswordForm } from "@/components/PasswordForm";
import { useToast } from "@/components/ToastProvider";
import { TwoFactorForm } from "@/components/TwoFactorForm";
import { api, AuthResult, SignInResult } from "@/lib/api";

function ResetPassword() {
  const token = useSearchParams().get("token");
  const { applySession } = useAuth();
  const router = useRouter();
  const toast = useToast();

  const [challenge, setChallenge] = useState("");

  function enter(result: AuthResult) {
    router.replace("/");
    applySession(result);
  }

  async function reset(password: string) {
    const { data } = await api<SignInResult>("/auth/reset-password", { method: "POST", body: { token, password } });
    toast("Đã đặt mật khẩu mới.");
    if ("challenge" in data) setChallenge(data.challenge);
    else enter(data);
  }

  if (challenge) return <TwoFactorForm challenge={challenge} onDone={enter} onBack={() => router.replace("/login")} />;

  return (
    <div className="w-full max-w-sm">
      <AuthLogo />
      <div className="card space-y-4 p-6">
        <h1 className="text-xl font-bold">Đặt mật khẩu mới</h1>
        {token ? (
          <PasswordForm button="Lưu và đăng nhập" onSubmit={reset} />
        ) : (
          <p className="text-sm text-danger">Link không đầy đủ. Hãy mở lại đúng link bạn nhận được.</p>
        )}
        <Link href="/forgot-password" className="block text-center text-sm text-primary">Yêu cầu link mới</Link>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPassword />
    </Suspense>
  );
}
