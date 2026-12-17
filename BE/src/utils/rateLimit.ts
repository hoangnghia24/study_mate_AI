import type { NextFunction, Request, Response } from "express";
import { ApiError } from "./http.js";

const WINDOW_MS = 60_000;
const MAX_CALLS = 10;
const calls = new Map<string, number[]>();

/** Giới hạn endpoint AI: 10 lần mỗi phút cho mỗi tài khoản (hoặc IP) (BE-11). */
export function aiRateLimit(req: Request, _res: Response, next: NextFunction) {
  const key = req.user ? `user:${req.user._id}` : (req.ip ?? "unknown");
  const now = Date.now();
  const recent = (calls.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= MAX_CALLS) {
    next(new ApiError(429, "RATE_LIMITED", "Bạn gọi AI quá nhiều, hãy thử lại sau 1 phút."));
    return;
  }
  recent.push(now);
  calls.set(key, recent);
  next();
}

/** Xóa bộ đếm (dùng trong test). */
export function resetAiRateLimit() {
  calls.clear();
}
