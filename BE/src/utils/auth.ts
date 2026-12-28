import bcrypt from "bcryptjs";
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { isValidObjectId } from "mongoose";
import { config } from "../config.js";
import { Session } from "../models/Session.js";
import { User, type UserDoc } from "../models/User.js";
import { ApiError } from "./http.js";
import { matchTotp } from "./totp.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Người dùng đã đăng nhập (gán bởi requireAuth). */
      user?: UserDoc;
      /** Phiên đăng nhập của thiết bị đang gọi (gán bởi requireAuth). */
      sessionId?: string;
    }
  }
}

export const hashPassword = (password: string) => bcrypt.hash(password, 10);

/** Mã băm của một mật khẩu không ai biết, để email chưa đăng ký cũng mất thời gian kiểm tra như email đã đăng ký. */
const unusedHash = hashPassword(randomBytes(24).toString("base64url"));
export const checkPassword = async (password: string, hash?: string) => bcrypt.compare(password, hash ?? (await unusedHash));

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Đặt mật khẩu mới: đăng xuất mọi nơi và hủy link đặt lại mật khẩu đang chờ. */
export async function setPassword(user: UserDoc, password: string) {
  user.set({
    passwordHash: await hashPassword(password),
    tokenVersion: (user.tokenVersion ?? 0) + 1,
    resetTokenHash: null,
    resetExpiresAt: null,
    resetRequestedAt: null,
    weakPassword: false,
  });
  await user.save();
  await Session.deleteMany({ user: user._id });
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

/** Phiên đăng nhập (và token của nó) hết hạn sau 7 ngày. */
const SESSION_DAYS = 7;

/** Đăng nhập xong: ghi nhận thiết bị và cấp token cho riêng thiết bị đó. */
export async function startSession(req: Request, user: UserDoc) {
  user.lastLoginAt = new Date();
  await user.save();
  const session = await Session.create({
    user: user._id,
    userAgent: (req.headers["user-agent"] ?? "").slice(0, 300),
    ip: req.ip ?? "",
    expiresAt: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000),
  });
  const token = jwt.sign({ sub: String(user._id), sid: String(session._id), ver: user.tokenVersion ?? 0 }, config.jwtSecret, { expiresIn: `${SESSION_DAYS}d` });
  return { token, user: publicUser(user) };
}

/**
 * Mật khẩu (hoặc link đặt lại mật khẩu) đã đúng: đăng nhập luôn, hoặc nếu tài khoản bật xác thực hai bước
 * thì trả về "challenge" (hạn 5 phút) để gửi kèm mã. Challenge không dùng thay token đăng nhập được.
 */
export async function signIn(req: Request, user: UserDoc) {
  if (!user.totpSecret) return startSession(req, user);
  const challenge = jwt.sign({ sub: String(user._id), purpose: "2fa", ver: user.tokenVersion ?? 0 }, config.jwtSecret, { expiresIn: "5m" });
  return { twoFactor: true as const, challenge };
}

function readToken(token: string): jwt.JwtPayload | null {
  try {
    return jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] }) as jwt.JwtPayload;
  } catch {
    return null;
  }
}

/** Tìm tài khoản đang chờ nhập mã xác thực hai bước. */
export async function findUserByChallenge(challenge: unknown) {
  const payload = typeof challenge === "string" ? readToken(challenge) : null;
  if (payload?.purpose !== "2fa" || !isValidObjectId(payload.sub)) return null;
  const user = await User.findById(payload.sub);
  return user && payload.ver === (user.tokenVersion ?? 0) ? user : null;
}

/** Kiểm tra mã 6 số hoặc mã khôi phục. Mã đúng thì bị đánh dấu đã dùng ngay, gửi hai lần cùng lúc cũng chỉ một lần được nhận. */
export async function takeSecondFactor(user: UserDoc, input: unknown): Promise<boolean> {
  if (typeof input !== "string" || !user.totpSecret) return false;
  const code = input.replace(/\s/g, "").toUpperCase();
  const step = matchTotp(user.totpSecret, code);
  if (step !== null) {
    const used = await User.updateOne({ _id: user._id, totpLastStep: { $lt: step } }, { totpLastStep: step });
    return used.modifiedCount === 1;
  }
  const hash = hashRecoveryCode(code);
  const used = await User.updateOne({ _id: user._id, recoveryCodeHashes: hash }, { $pull: { recoveryCodeHashes: hash } });
  return used.modifiedCount === 1;
}

export const hashRecoveryCode = (code: string) => sha256(code.replace(/-/g, ""));

/** Tắt xác thực hai bước (chưa lưu). */
export const clearTwoFactor = (user: UserDoc) => user.set({ totpSecret: null, totpPending: null, recoveryCodeHashes: [] });

/** Mã 6 số gửi qua email quá ngắn để băm thường (thử hết được), nên băm kèm khóa của máy chủ. */
export const hashEmailCode = (code: string) => createHmac("sha256", config.jwtSecret).update(code).digest("hex");

export const publicUser = (user: UserDoc) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  role: user.role,
  locked: user.locked,
  createdAt: user.createdAt,
  lastLoginAt: user.lastLoginAt,
  weakPassword: user.weakPassword,
  twoFactor: Boolean(user.totpSecret),
});

const SEEN_EVERY_MS = 5 * 60_000;
const unauthorized = () => new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");

/** Đọc header "Authorization: Bearer <token>", tải user từ DB (để tài khoản bị khóa/xóa mất quyền ngay). */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw unauthorized();
  const payload = readToken(token);
  if (!payload || !isValidObjectId(payload.sub) || !isValidObjectId(payload.sid)) throw unauthorized();
  const [user, session] = await Promise.all([
    User.findById(payload.sub),
    Session.findOne({ _id: payload.sid, user: payload.sub }),
  ]);
  // Phiên đã đăng xuất, hoặc token cấp trước lần đổi mật khẩu gần nhất, thì không dùng được nữa.
  if (!user || !session || payload.ver !== (user.tokenVersion ?? 0)) throw unauthorized();
  if (user.locked) throw new ApiError(403, "ACCOUNT_LOCKED", "Tài khoản của bạn đã bị khóa.");
  // Đủ để biết thiết bị còn dùng hay không mà không phải ghi DB ở mọi request.
  if (Date.now() - session.lastSeenAt.getTime() > SEEN_EVERY_MS) {
    await Session.updateOne({ _id: session._id }, { lastSeenAt: new Date(), ip: req.ip ?? "" });
  }
  req.user = user;
  req.sessionId = String(session._id);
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
