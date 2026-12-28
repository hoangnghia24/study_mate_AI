"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { api, ApiError, AuthResult, errorText, SignInResult, SignUpResult } from "@/lib/api";
import { useAuth } from "./AuthProvider";
import { CodeForm } from "./CodeForm";
import { PasswordInput } from "./PasswordInput";
import { TwoFactorForm } from "./TwoFactorForm";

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
  const { applySession } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // Đăng nhập: đang chờ mã hai bước. Đăng ký: đang chờ mã gửi qua email.
  const [challenge, setChallenge] = useState("");
  const [signupId, setSignupId] = useState("");
  const [resend, setResend] = useState<{ busy: boolean; message: string }>({ busy: false, message: "" });
  const isRegister = mode === "register";

  async function signUp() {
    const { data } = await api<SignUpResult>("/auth/register", { method: "POST", body: { name: name.trim(), email: email.trim(), password } });
    if ("signupId" in data) setSignupId(data.signupId);
    else applySession(data);
  }

  async function signIn() {
    const { data } = await api<SignInResult>("/auth/login", { method: "POST", body: { email: email.trim(), password } });
    if ("challenge" in data) setChallenge(data.challenge);
    else applySession(data);
  }

  async function sendAgain() {
    setResend({ busy: true, message: "" });
    try {
      await signUp();
      setResend({ busy: false, message: "Đã gửi mã mới. Mã trong thư cũ không dùng cho lần này nữa." });
    } catch (e) {
      setResend({ busy: false, message: errorText(e) });
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setFieldErrors({});
    try {
      await (isRegister ? signUp() : signIn());
    } catch (e) {
      if (e instanceof ApiError && e.details) setFieldErrors(e.details);
      else setError(errorText(e));
    }
    setBusy(false);
  }

  if (challenge) return <TwoFactorForm challenge={challenge} onDone={applySession} onBack={() => { setChallenge(""); setPassword(""); }} />;
  if (signupId) {
    return (
      <div className="w-full max-w-sm">
        <AuthLogo />
        <CodeForm
          key={signupId}
          title="Xác minh email"
          hint={`Chúng tôi vừa gửi thư tới ${email.trim()}. Nhập mã 6 số trong thư để tạo tài khoản. Mã có hạn 15 phút.`}
          button="Tạo tài khoản"
          onSubmit={async (code) => applySession((await api<AuthResult>("/auth/register/verify", { method: "POST", body: { signupId, code } })).data)}
        >
          {resend.message && <p role="status" className="text-center text-sm">{resend.message}</p>}
          <div className="flex justify-between text-sm font-semibold text-primary">
            <button type="button" onClick={() => setSignupId("")}>← Sửa email</button>
            <button type="button" onClick={sendAgain} disabled={resend.busy}>{resend.busy ? "Đang gửi..." : "Gửi lại mã"}</button>
          </div>
          <p className="text-center text-xs text-muted">Không thấy thư? Hãy xem cả mục thư rác.</p>
        </CodeForm>
      </div>
    );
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
        <PasswordInput label="Mật khẩu" value={password} onChange={setPassword} error={fieldErrors.password} isNew={isRegister} hint={isRegister} />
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
