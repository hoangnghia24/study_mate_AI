"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText, formatDateTime, LoginSession } from "@/lib/api";
import { useToast } from "./ToastProvider";

const first = (text: string, names: [RegExp, string][], fallback: string) => names.find(([pattern]) => pattern.test(text))?.[1] ?? fallback;

/** "Chrome trên Windows" từ chuỗi User-Agent. Edge, Opera cũng tự nhận là Chrome nên xét trước. */
function deviceName(userAgent: string) {
  const browser = first(userAgent, [[/Edg/, "Edge"], [/OPR/, "Opera"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"]], "Trình duyệt khác");
  const system = first(userAgent, [[/Android/, "Android"], [/iPhone|iPad/, "iPhone/iPad"], [/Windows/, "Windows"], [/Mac OS/, "macOS"], [/Linux/, "Linux"]], "");
  return system ? `${browser} trên ${system}` : browser;
}

/** Các thiết bị đang đăng nhập, đăng xuất từ xa được. */
export function SessionsCard() {
  const toast = useToast();
  const [sessions, setSessions] = useState<LoginSession[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(
    () => api<LoginSession[]>("/auth/sessions").then((res) => { setSessions(res.data); setError(""); }).catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => { load(); }, [load]);

  async function signOut(path: string, done: string) {
    try {
      await api(path, { method: "DELETE" });
      toast(done);
    } catch (e) {
      toast(errorText(e), "error");
    }
    await load();
  }

  return (
    <section className="card p-6">
      <h2 className="mb-1 font-semibold">Thiết bị đang đăng nhập</h2>
      <p className="mb-4 text-sm text-muted">Thấy thiết bị lạ thì đăng xuất thiết bị đó rồi đổi mật khẩu.</p>
      {error && <p className="text-sm text-danger">{error}</p>}
      {!sessions && !error && <p className="text-sm text-muted">Đang tải...</p>}
      <ul className="divide-y divide-line">
        {sessions?.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0 text-sm">
              <p className="font-medium">{deviceName(s.userAgent)}</p>
              <p className="text-xs text-muted wrap-anywhere">{s.ip} · Dùng gần nhất {formatDateTime(s.lastSeenAt)}</p>
            </div>
            {s.current ? (
              <span className="badge shrink-0 bg-primary-soft text-primary">Thiết bị này</span>
            ) : (
              <button className="btn-outline shrink-0 px-2.5 py-1 text-xs" onClick={() => signOut(`/auth/sessions/${s.id}`, "Đã đăng xuất thiết bị.")}>Đăng xuất</button>
            )}
          </li>
        ))}
      </ul>
      {sessions && sessions.length > 1 && (
        <button className="btn-outline mt-3" onClick={() => signOut("/auth/sessions", "Đã đăng xuất mọi thiết bị khác.")}>Đăng xuất mọi thiết bị khác</button>
      )}
    </section>
  );
}
