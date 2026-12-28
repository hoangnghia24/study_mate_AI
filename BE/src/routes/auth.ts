import { Router } from "express";
import { User } from "../models/User.js";
import { checkPassword, createResetLink, findUserByResetToken, hashPassword, publicUser, requireAuth, setPassword, signToken } from "../utils/auth.js";
import { ApiError, validationError } from "../utils/http.js";
import { canSendMail, sendResetMail } from "../utils/mail.js";
import { takeLoginAttempt } from "../utils/rateLimit.js";

export const authRouter = Router();

const validName = (name: unknown): name is string => typeof name === "string" && !!name.trim() && name.trim().length <= 60;
const validPassword = (password: unknown): password is string =>
  typeof password === "string" && password.length >= 6 && password.length <= 100;
const NAME_ERROR = "Họ tên bắt buộc, 1–60 ký tự.";
const PASSWORD_ERROR = "Mật khẩu cần 6–100 ký tự.";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Đăng ký công khai luôn tạo tài khoản người học. Tài khoản quản trị tạo bằng `npm run create-admin` hoặc `npm run seed`. */
authRouter.post("/register", async (req, res) => {
  const { name, email, password } = (req.body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  if (!validName(name)) errors.name = NAME_ERROR;
  if (typeof email !== "string" || !EMAIL.test(email.trim())) errors.email = "Email không hợp lệ.";
  if (!validPassword(password)) errors.password = PASSWORD_ERROR;
  if (!errors.email && (await User.exists({ email: (email as string).trim().toLowerCase() }))) {
    errors.email = "Email đã được đăng ký.";
  }
  if (Object.keys(errors).length) throw validationError(errors);

  const user = await User.create({
    name: (name as string).trim(),
    email: (email as string).trim(),
    passwordHash: await hashPassword(password as string),
    role: "user",
    lastLoginAt: new Date(),
  });
  res.status(201).json({ data: { token: signToken(user), user: publicUser(user) } });
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = (req.body ?? {}) as Record<string, unknown>;
  const loginEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const refundAttempt = takeLoginAttempt(req.ip ?? "unknown", loginEmail);
  const user = loginEmail ? await User.findOne({ email: loginEmail }) : null;
  if (!user || typeof password !== "string" || !(await checkPassword(password, user.passwordHash))) {
    throw new ApiError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
  }
  refundAttempt();
  if (user.locked) throw new ApiError(403, "ACCOUNT_LOCKED", "Tài khoản của bạn đã bị khóa.");
  user.lastLoginAt = new Date();
  await user.save();
  res.json({ data: { token: signToken(user), user: publicUser(user) } });
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ data: publicUser(req.user!) });
});

/** Trang hồ sơ: đổi họ tên. */
authRouter.patch("/me", requireAuth, async (req, res) => {
  const name: unknown = req.body?.name;
  if (!validName(name)) throw validationError({ name: NAME_ERROR });
  req.user!.name = name.trim();
  await req.user!.save();
  res.json({ data: publicUser(req.user!) });
});

/** Đổi mật khẩu: các thiết bị khác bị đăng xuất, thiết bị này nhận token mới. */
authRouter.post("/change-password", requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = (req.body ?? {}) as Record<string, unknown>;
  const user = req.user!;
  if (!validPassword(newPassword)) throw validationError({ newPassword: PASSWORD_ERROR });
  const refundAttempt = takeLoginAttempt(req.ip ?? "unknown", user.email, "nhập sai mật khẩu");
  if (typeof currentPassword !== "string" || !(await checkPassword(currentPassword, user.passwordHash))) {
    throw validationError({ currentPassword: "Mật khẩu hiện tại không đúng." });
  }
  refundAttempt();
  await setPassword(user, newPassword);
  res.json({ data: { token: signToken(user), user: publicUser(user) } });
});

/**
 * Quên mật khẩu: có SMTP thì gửi link qua email, không thì báo cho quản trị viên tạo link ở trang Tài khoản.
 * Luôn trả cùng một kết quả để không lộ email nào đã đăng ký.
 */
authRouter.post("/forgot-password", async (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!EMAIL.test(email)) throw validationError({ email: "Email không hợp lệ." });
  takeLoginAttempt(req.ip ?? "unknown", `forgot ${email}`, "yêu cầu đặt lại mật khẩu");
  const user = await User.findOne({ email });
  if (user) {
    user.resetRequestedAt = new Date();
    if (canSendMail) {
      const link = await createResetLink(user, 1);
      // Không chờ gửi xong, để thời gian phản hồi không cho biết email có tồn tại hay không.
      sendResetMail(user.email, user.name, link).catch((error) => console.error("Could not send reset email:", error));
    } else {
      await user.save();
    }
  }
  res.json({ data: { byEmail: canSendMail } });
});

/** Đặt mật khẩu mới bằng token trong link, xong thì đăng nhập luôn. */
authRouter.post("/reset-password", async (req, res) => {
  const { token, password } = (req.body ?? {}) as Record<string, unknown>;
  if (!validPassword(password)) throw validationError({ password: PASSWORD_ERROR });
  const user = typeof token === "string" && token ? await findUserByResetToken(token) : null;
  if (!user) throw new ApiError(400, "RESET_LINK_INVALID", "Link đặt lại mật khẩu không đúng, đã dùng hoặc đã hết hạn.");
  if (user.locked) throw new ApiError(403, "ACCOUNT_LOCKED", "Tài khoản của bạn đã bị khóa.");
  await setPassword(user, password);
  res.json({ data: { token: signToken(user), user: publicUser(user) } });
});
