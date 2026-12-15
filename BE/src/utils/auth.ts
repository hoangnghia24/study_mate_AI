import bcrypt from "bcryptjs";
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

/** Token đăng nhập hết hạn sau 7 ngày. */
export const signToken = (user: UserDoc) =>
  jwt.sign({ sub: String(user._id), role: user.role }, config.jwtSecret, { expiresIn: "7d" });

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
  let userId: string;
  try {
    userId = String((jwt.verify(token, config.jwtSecret) as jwt.JwtPayload).sub);
  } catch {
    throw unauthorized();
  }
  const user = isValidObjectId(userId) ? await User.findById(userId) : null;
  if (!user) throw unauthorized();
  if (user.locked) throw new ApiError(403, "ACCOUNT_LOCKED", "Tài khoản của bạn đã bị khóa.");
  req.user = user;
  next();
}

/** Chỉ cho phép role được chỉ định (user: học tập, admin: quản trị). */
export function requireRole(role: "user" | "admin") {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.user?.role !== role) {
      const message = role === "admin" ? "Chỉ quản trị viên được dùng chức năng này." : "Tài khoản quản trị không dùng chức năng ghi chú.";
      throw new ApiError(403, "FORBIDDEN", message);
    }
    next();
  };
}
