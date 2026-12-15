import { Router } from "express";
import { User } from "../models/User.js";
import { checkPassword, hashPassword, publicUser, requireAuth, signToken } from "../utils/auth.js";
import { ApiError, validationError } from "../utils/http.js";

export const authRouter = Router();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Đăng ký. Tài khoản đầu tiên của hệ thống tự thành admin. */
authRouter.post("/register", async (req, res) => {
  const { name, email, password } = (req.body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  if (typeof name !== "string" || !name.trim() || name.trim().length > 60) errors.name = "Họ tên bắt buộc, 1–60 ký tự.";
  if (typeof email !== "string" || !EMAIL.test(email.trim())) errors.email = "Email không hợp lệ.";
  if (typeof password !== "string" || password.length < 6 || password.length > 100) {
    errors.password = "Mật khẩu cần 6–100 ký tự.";
  }
  if (!errors.email && (await User.exists({ email: (email as string).trim().toLowerCase() }))) {
    errors.email = "Email đã được đăng ký.";
  }
  if (Object.keys(errors).length) throw validationError(errors);

  const isFirst = (await User.estimatedDocumentCount()) === 0;
  const user = await User.create({
    name: (name as string).trim(),
    email: (email as string).trim(),
    passwordHash: await hashPassword(password as string),
    role: isFirst ? "admin" : "user",
    lastLoginAt: new Date(),
  });
  res.status(201).json({ data: { token: signToken(user), user: publicUser(user) } });
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = (req.body ?? {}) as Record<string, unknown>;
  const user =
    typeof email === "string" ? await User.findOne({ email: email.trim().toLowerCase() }) : null;
  if (!user || typeof password !== "string" || !(await checkPassword(password, user.passwordHash))) {
    throw new ApiError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
  }
  if (user.locked) throw new ApiError(403, "ACCOUNT_LOCKED", "Tài khoản của bạn đã bị khóa.");
  user.lastLoginAt = new Date();
  await user.save();
  res.json({ data: { token: signToken(user), user: publicUser(user) } });
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ data: publicUser(req.user!) });
});
