import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { isValidObjectId } from "mongoose";
import { config } from "../config.js";
import { User, type UserDoc } from "../models/User.js";
import { ApiError } from "./http.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Người dùng đã đăng nhập (gán bởi requireAuth). */
      user?: UserDoc;
    }
  }
}

export const hashPassword = (password: string) => bcrypt.hash(password, 10);
export const checkPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Đặt mật khẩu mới: đăng xuất mọi nơi và hủy link đặt lại mật khẩu đang chờ. */
export async function setPassword(user: UserDoc, password: string) {
  user.set({
    passwordHash: await hashPassword(password),
    tokenVersion: (user.tokenVersion ?? 0) + 1,
    resetTokenHash: null,
    resetExpiresAt: null,
    resetRequestedAt: null,
  });
  await user.save();
}

/** Tạo link đặt lại mật khẩu dùng một lần (link cũ mất hiệu lực). DB chỉ lưu mã băm. */
export async function createResetLink(user: UserDoc, hours: number) {
  const token = randomBytes(32).toString("base64url");
  user.set({ resetTokenHash: sha256(token), resetExpiresAt: new Date(Date.now() + hours * 60 * 60 * 1000) });
  await user.save();
  return `${config.frontendOrigins[0]}/reset-password?token=${token}`;
}

export const findUserByResetToken = (token: string) =>
  User.findOne({ resetTokenHash: sha256(token), resetExpiresAt: { $gt: new Date() } });

/** Token đăng nhập hết hạn sau 7 ngày. */
export const signToken = (user: UserDoc) =>
  jwt.sign({ sub: String(user._id), role: user.role, ver: user.tokenVersion ?? 0 }, config.jwtSecret, { expiresIn: "7d" });

export const publicUser = (user: UserDoc) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  role: user.role,
  locked: user.locked,
  createdAt: user.createdAt,
  lastLoginAt: user.lastLoginAt,
});

const unauthorized = () => new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");

/** Đọc header "Authorization: Bearer <token>", tải user từ DB (để tài khoản bị khóa/xóa mất quyền ngay). */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw unauthorized();
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
  } catch {
    throw unauthorized();
  }
  const user = isValidObjectId(payload.sub) ? await User.findById(payload.sub) : null;
  // Token cấp trước lần đổi mật khẩu gần nhất thì không dùng được nữa.
  if (!user || (payload.ver ?? 0) !== (user.tokenVersion ?? 0)) throw unauthorized();
  if (user.locked) throw new ApiError(403, "ACCOUNT_LOCKED", "Tài khoản của bạn đã bị khóa.");
  req.user = user;
  next();
}

/** Chỉ cho phép role được chỉ định (admin: trang quản trị). Admin vẫn dùng mọi chức năng của người học. */
export function requireRole(role: "admin") {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.user?.role !== role) {
      throw new ApiError(403, "FORBIDDEN", "Chỉ quản trị viên được dùng chức năng này.");
    }
    next();
  };
}
