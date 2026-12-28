import type { NextFunction, Request, Response } from "express";
import { ApiError } from "./http.js";

const WINDOW_MS = 60_000;
const MAX_CALLS = 10;
const calls = new Map<string, number[]>();

/** Tính một lần gọi AI cho tài khoản (hoặc IP), quá 10 lần mỗi phút thì báo 429. */
export function takeAiCall(req: Request) {
  const key = req.user ? `user:${req.user._id}` : (req.ip ?? "unknown");
  const now = Date.now();
  const recent = (calls.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= MAX_CALLS) {
    throw new ApiError(429, "RATE_LIMITED", "Bạn gọi AI quá nhiều, hãy thử lại sau 1 phút.");
  }
  recent.push(now);
  calls.set(key, recent);
}

/** Giới hạn endpoint AI (BE-11). */
export function aiRateLimit(req: Request, _res: Response, next: NextFunction) {
  takeAiCall(req);
  next();
}

/** Xóa bộ đếm (dùng trong test). */
export function resetAiRateLimit() {
  calls.clear();
}

/* ---------- Chống dò mật khẩu ---------- */

const LOGIN_WINDOW_MS = 15 * 60_000;
/** Số lần nhập sai cho mỗi email từ một địa chỉ IP. */
const MAX_WRONG_PER_EMAIL = 5;
/** Số lần nhập sai từ một IP cho mọi email (cao hơn vì cả lớp có thể dùng chung một mạng). */
const MAX_WRONG_PER_IP = 50;
const logins = new Map<string, number[]>();

/**
 * Tính trước một lần thử (gửi nhiều request cùng lúc cũng không vượt được giới hạn).
 * Trả về hàm hoàn lại, gọi khi mật khẩu đúng. Quá giới hạn thì báo 429.
 */
export function takeLoginAttempt(ip: string, email: string, action = "đăng nhập sai") {
  const now = Date.now();
  // Dọn bộ đếm đã hết hạn để bộ nhớ không phình mãi.
  for (const [key, times] of logins) {
    const recent = times.filter((time) => now - time < LOGIN_WINDOW_MS);
    if (recent.length) logins.set(key, recent);
    else logins.delete(key);
  }
  const emailKey = `${ip} ${email}`;
  for (const [key, max] of [[emailKey, MAX_WRONG_PER_EMAIL], [ip, MAX_WRONG_PER_IP]] as const) {
    const times = logins.get(key) ?? [];
    if (times.length >= max) {
      const minutes = Math.ceil((times[0] + LOGIN_WINDOW_MS - now) / 60_000);
      throw new ApiError(429, "TOO_MANY_LOGINS", `Bạn đã ${action} quá nhiều lần. Hãy thử lại sau ${minutes} phút.`);
    }
  }
  for (const key of [emailKey, ip]) logins.set(key, [...(logins.get(key) ?? []), now]);

  return () => {
    logins.delete(emailKey);
    const times = logins.get(ip) ?? [];
    logins.set(ip, times.filter((_, i) => i !== times.indexOf(now)));
  };
}

/** Xóa bộ đếm (dùng trong test). */
export function resetLoginLimit() {
  logins.clear();
}
