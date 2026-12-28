import type { NextFunction, Request, Response } from "express";
import { ApiError } from "./http.js";

const WINDOW_MS = 60_000;
const MAX_CALLS = 10;
const calls = new Map<string, number[]>();

/** Tính một lần gọi AI cho tài khoản (hoặc IP). Trả về false nếu đã đủ 10 lần trong phút này. */
export function tryAiCall(req: Request): boolean {
  const key = req.user ? `user:${req.user._id}` : (req.ip ?? "unknown");
  const now = Date.now();
  const recent = (calls.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= MAX_CALLS) return false;
  recent.push(now);
  calls.set(key, recent);
  return true;
}

/** Như tryAiCall nhưng hết lượt thì báo 429. */
export function takeAiCall(req: Request) {
  if (!tryAiCall(req)) throw new ApiError(429, "RATE_LIMITED", "Bạn gọi AI quá nhiều, hãy thử lại sau 1 phút.");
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
/** Số lần nhập sai cho mỗi email từ mọi địa chỉ IP cộng lại (kẻ dò mật khẩu có thể đổi IP liên tục). */
const MAX_WRONG_PER_ACCOUNT = 20;
const logins = new Map<string, number[]>();

/**
 * Tính trước một lần thử (gửi nhiều request cùng lúc cũng không vượt được giới hạn).
 * Trả về hàm hoàn lại, gọi khi mật khẩu đúng. Quá giới hạn thì báo 429.
 */
export function takeLoginAttempt(ip: string, email: string, action = "đăng nhập sai", maxPerAccount = MAX_WRONG_PER_ACCOUNT) {
  const now = Date.now();
  // Dọn bộ đếm đã hết hạn để bộ nhớ không phình mãi.
  for (const [key, times] of logins) {
    const recent = times.filter((time) => now - time < LOGIN_WINDOW_MS);
    if (recent.length) logins.set(key, recent);
    else logins.delete(key);
  }
  const emailKey = `${ip} ${email}`;
  const accountKey = `* ${email}`;
  for (const [key, max] of [[emailKey, MAX_WRONG_PER_EMAIL], [accountKey, maxPerAccount], [ip, MAX_WRONG_PER_IP]] as const) {
    const times = logins.get(key) ?? [];
    if (times.length >= max) {
      const minutes = Math.ceil((times[0] + LOGIN_WINDOW_MS - now) / 60_000);
      throw new ApiError(429, "TOO_MANY_LOGINS", `Bạn đã ${action} quá nhiều lần. Hãy thử lại sau ${minutes} phút.`);
    }
  }
  for (const key of [emailKey, accountKey, ip]) logins.set(key, [...(logins.get(key) ?? []), now]);

  return () => {
    logins.delete(emailKey);
    logins.delete(accountKey);
    const times = logins.get(ip) ?? [];
    logins.set(ip, times.filter((_, i) => i !== times.indexOf(now)));
  };
}

/** Giới hạn số lần đăng ký: 5 lần mỗi email (10 nếu từ nhiều địa chỉ IP) và 50 lần mỗi địa chỉ IP trong 15 phút, đếm riêng với đăng nhập sai. */
export const takeSignupAttempt = (ip: string, email: string) => takeLoginAttempt(`signup ${ip}`, `signup ${email}`, "đăng ký", 10);

/** Xóa bộ đếm (dùng trong test). */
export function resetLoginLimit() {
  logins.clear();
}
