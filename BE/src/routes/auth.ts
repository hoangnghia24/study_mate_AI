import { Router, type Request } from "express";
import { randomInt } from "node:crypto";
import { isValidObjectId } from "mongoose";
import { PendingSignup } from "../models/PendingSignup.js";
import { Session } from "../models/Session.js";
import { User } from "../models/User.js";
import {
  checkPassword, clearTwoFactor, createResetLink, findUserByChallenge, findUserByResetToken, hashEmailCode, hashPassword, hashRecoveryCode,
  publicUser, requireAuth, setPassword, signIn, startSession, takeSecondFactor,
} from "../utils/auth.js";
import { ApiError, notFound, validationError } from "../utils/http.js";
import { canSendMail, sendAlreadyRegistered, sendResetMail, sendSignupCode } from "../utils/mail.js";
import { passwordProblem } from "../utils/passwordPolicy.js";
import { takeLoginAttempt, takeSignupAttempt } from "../utils/rateLimit.js";
import { matchTotp, newRecoveryCodes, newTotpSecret, totpUri } from "../utils/totp.js";

export const authRouter = Router();

// Token và mã khôi phục không được nằm lại trong bộ nhớ đệm.
authRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

const validName = (name: unknown): name is string => typeof name === "string" && !!name.trim() && name.trim().length <= 60;
const NAME_ERROR = "Họ tên bắt buộc, 1–60 ký tự.";
const EMAIL_TAKEN = "Email đã được đăng ký.";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SIGNUP_CODE_MINUTES = 15;
/** Số lần nhập mã cho mỗi mã đã gửi. */
const SIGNUP_CODE_ATTEMPTS = 5;

const clientIp = (req: Request) => req.ip ?? "unknown";
const accountLocked = () => new ApiError(403, "ACCOUNT_LOCKED", "Tài khoản của bạn đã bị khóa.");

/** Tạo tài khoản người học. Hai request đăng ký cùng email một lúc thì chỉ một được nhận. */
async function createUser(data: { name: string; email: string; passwordHash: string }) {
  try {
    return await User.create({ ...data, role: "user" });
  } catch (error) {
    if ((error as { code?: unknown }).code === 11000) throw validationError({ email: EMAIL_TAKEN });
    throw error;
  }
}

/**
 * Đăng ký công khai luôn tạo tài khoản người học. Tài khoản quản trị tạo bằng `npm run create-admin` hoặc `npm run seed`.
 * Có SMTP thì gửi mã tới email và chỉ tạo tài khoản khi nhập đúng mã (/register/verify). Email đã đăng ký cũng nhận
 * cùng một câu trả lời, chỉ chủ email biết qua thư. Gọi lại để gửi mã mới.
 */
authRouter.post("/register", async (req, res) => {
  const { name, email, password } = (req.body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  if (!validName(name)) errors.name = NAME_ERROR;
  if (typeof email !== "string" || email.length > 254 || !EMAIL.test(email.trim())) errors.email = "Email không hợp lệ.";
  const problem = passwordProblem(password, { name: String(name ?? ""), email: String(email ?? "") });
  if (problem) errors.password = problem;
  if (Object.keys(errors).length) throw validationError(errors);

  const signup = { name: (name as string).trim(), email: (email as string).trim().toLowerCase() };
  takeSignupAttempt(clientIp(req), signup.email);
  const taken = await User.exists({ email: signup.email });
  if (!canSendMail) {
    if (taken) throw validationError({ email: EMAIL_TAKEN });
    const user = await createUser({ ...signup, passwordHash: await hashPassword(password as string) });
    res.status(201).json({ data: await startSession(req, user) });
    return;
  }

  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const pending = await PendingSignup.create({
    ...signup,
    passwordHash: await hashPassword(password as string),
    codeHash: hashEmailCode(code),
    expiresAt: new Date(Date.now() + SIGNUP_CODE_MINUTES * 60_000),
  });
  try {
    await (taken ? sendAlreadyRegistered(signup.email) : sendSignupCode(signup.email, code, SIGNUP_CODE_MINUTES));
  } catch (error) {
    console.error("Could not send signup email:", error);
    throw new ApiError(503, "MAIL_FAILED", "Không gửi được email xác minh. Hãy kiểm tra lại email hoặc thử lại sau.");
  }
  res.status(202).json({ data: { verifyEmail: true, signupId: String(pending._id) } });
});

/** Nhập mã đã gửi qua email: tạo tài khoản và đăng nhập. */
authRouter.post("/register/verify", async (req, res) => {
  const { signupId, code } = (req.body ?? {}) as Record<string, unknown>;
  const active = { _id: signupId, expiresAt: { $gt: new Date() } };
  // Tính lần thử trước khi so mã, để gửi nhiều request cùng lúc cũng không vượt được giới hạn.
  const pending = typeof signupId === "string" && isValidObjectId(signupId)
    ? await PendingSignup.findOneAndUpdate({ ...active, attempts: { $lt: SIGNUP_CODE_ATTEMPTS } }, { $inc: { attempts: 1 } })
    : null;
  if (!pending) throw new ApiError(400, "SIGNUP_CODE_EXPIRED", "Mã đã hết hạn hoặc nhập sai quá nhiều lần. Hãy bấm gửi lại mã.");
  if (typeof code !== "string" || hashEmailCode(code.trim()) !== pending.codeHash) {
    throw validationError({ code: "Mã không đúng. Hãy dùng mã trong email mới nhất." });
  }
  if (!(await PendingSignup.findOneAndDelete({ _id: pending._id }))) throw validationError({ code: "Mã đã được dùng." });
  const user = await createUser({ name: pending.name, email: pending.email, passwordHash: pending.passwordHash });
  await PendingSignup.deleteMany({ email: pending.email });
  res.status(201).json({ data: await startSession(req, user) });
});

/** Đúng mật khẩu thì trả {token, user}, hoặc {twoFactor: true, challenge} nếu tài khoản bật xác thực hai bước. */
authRouter.post("/login", async (req, res) => {
  const { email, password } = (req.body ?? {}) as Record<string, unknown>;
  const loginEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const refundAttempt = takeLoginAttempt(clientIp(req), loginEmail);
  const user = loginEmail ? await User.findOne({ email: loginEmail }) : null;
  const correct = typeof password === "string" && (await checkPassword(password, user?.passwordHash));
  if (!user || !correct) throw new ApiError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
  refundAttempt();
  if (user.locked) throw accountLocked();
  user.weakPassword = passwordProblem(password, user) !== null;
  await user.save();
  res.json({ data: await signIn(req, user) });
});

/** Bước hai: mã 6 số trong ứng dụng xác thực, hoặc mã khôi phục. */
authRouter.post("/login/2fa", async (req, res) => {
  const { challenge, code } = (req.body ?? {}) as Record<string, unknown>;
  const user = await findUserByChallenge(challenge);
  if (!user) throw new ApiError(400, "CHALLENGE_EXPIRED", "Đã quá thời gian nhập mã. Hãy đăng nhập lại.");
  if (user.locked) throw accountLocked();
  await requireSecondFactor(req, user, code);
  res.json({ data: await startSession(req, user) });
});

type AuthUser = NonNullable<Request["user"]>;

/** Mã 6 số dễ dò hơn mật khẩu nên giới hạn chặt hơn: 10 lần sai mỗi tài khoản, tính cả mọi địa chỉ IP. */
async function requireSecondFactor(req: Request, user: AuthUser, code: unknown) {
  const refundAttempt = takeLoginAttempt(clientIp(req), `2fa ${user._id}`, "nhập sai mã", 10);
  if (!(await takeSecondFactor(user, code))) throw validationError({ code: "Mã không đúng hoặc đã được dùng." });
  refundAttempt();
}

/** Hỏi lại mật khẩu trước thao tác quan trọng, có giới hạn số lần sai như khi đăng nhập. */
async function requirePassword(req: Request, password: unknown, field: string) {
  const user = req.user!;
  const refundAttempt = takeLoginAttempt(clientIp(req), user.email, "nhập sai mật khẩu");
  if (typeof password !== "string" || !(await checkPassword(password, user.passwordHash))) {
    throw validationError({ [field]: "Mật khẩu hiện tại không đúng." });
  }
  refundAttempt();
}

/** Đăng xuất thiết bị này. */
authRouter.post("/logout", requireAuth, async (req, res) => {
  await Session.deleteOne({ _id: req.sessionId });
  res.status(204).end();
});

/** Các thiết bị đang đăng nhập. */
authRouter.get("/sessions", requireAuth, async (req, res) => {
  const sessions = await Session.find({ user: req.user!._id, expiresAt: { $gt: new Date() } }).sort({ lastSeenAt: -1 });
  res.json({
    data: sessions.map((s) => ({
      id: String(s._id),
      current: String(s._id) === req.sessionId,
      userAgent: s.userAgent,
      ip: s.ip,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
    })),
  });
});

/** Đăng xuất mọi thiết bị khác. */
authRouter.delete("/sessions", requireAuth, async (req, res) => {
  await Session.deleteMany({ user: req.user!._id, _id: { $ne: req.sessionId } });
  res.status(204).end();
});

authRouter.delete("/sessions/:id", requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const deleted = isValidObjectId(id) ? await Session.deleteOne({ _id: id, user: req.user!._id }) : null;
  if (!deleted?.deletedCount) throw notFound("session");
  res.status(204).end();
});

/** Bật xác thực hai bước, bước 1: tạo khóa để quét vào ứng dụng xác thực. Chưa có tác dụng tới khi nhập đúng mã. */
authRouter.post("/2fa/setup", requireAuth, async (req, res) => {
  const user = req.user!;
  if (user.totpSecret) throw new ApiError(409, "TWO_FACTOR_ON", "Xác thực hai bước đang bật rồi.");
  await requirePassword(req, req.body?.password, "password");
  user.totpPending = newTotpSecret();
  await user.save();
  res.json({ data: { secret: user.totpPending, uri: totpUri(user.totpPending, user.email) } });
});

/** Bước 2: nhập mã để xác nhận. Trả mã khôi phục, chỉ hiện một lần. */
authRouter.post("/2fa/enable", requireAuth, async (req, res) => {
  const user = req.user!;
  if (!user.totpPending) throw new ApiError(409, "TWO_FACTOR_NOT_STARTED", "Hãy bắt đầu lại việc bật xác thực hai bước.");
  const code: unknown = req.body?.code;
  const step = typeof code === "string" ? matchTotp(user.totpPending, code.replace(/\s/g, "")) : null;
  if (step === null) throw validationError({ code: "Mã không đúng. Hãy kiểm tra giờ trên điện thoại rồi thử mã mới." });
  const recoveryCodes = newRecoveryCodes();
  user.set({ totpSecret: user.totpPending, totpPending: null, totpLastStep: step, recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode) });
  await user.save();
  res.json({ data: { recoveryCodes, user: publicUser(user) } });
});

/** Tắt: cần cả mật khẩu và mã, để người mượn được máy đang đăng nhập không tự tắt được. */
authRouter.post("/2fa/disable", requireAuth, async (req, res) => {
  const user = req.user!;
  await requirePassword(req, req.body?.password, "password");
  await requireSecondFactor(req, user, req.body?.code);
  clearTwoFactor(user);
  await user.save();
  res.json({ data: publicUser(user) });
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
  const problem = passwordProblem(newPassword, user);
  if (problem) throw validationError({ newPassword: problem });
  await requirePassword(req, currentPassword, "currentPassword");
  await setPassword(user, newPassword as string);
  res.json({ data: await startSession(req, user) });
});

/**
 * Quên mật khẩu: có SMTP thì gửi link qua email, không thì báo cho quản trị viên tạo link ở trang Tài khoản.
 * Luôn trả cùng một kết quả để không lộ email nào đã đăng ký.
 */
authRouter.post("/forgot-password", async (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!EMAIL.test(email)) throw validationError({ email: "Email không hợp lệ." });
  takeLoginAttempt(clientIp(req), `forgot ${email}`, "yêu cầu đặt lại mật khẩu");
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

/** Đặt mật khẩu mới bằng token trong link, xong thì đăng nhập luôn (vẫn hỏi mã nếu bật xác thực hai bước). */
authRouter.post("/reset-password", async (req, res) => {
  const { token, password } = (req.body ?? {}) as Record<string, unknown>;
  const user = typeof token === "string" && token ? await findUserByResetToken(token) : null;
  if (!user) throw new ApiError(400, "RESET_LINK_INVALID", "Link đặt lại mật khẩu không đúng, đã dùng hoặc đã hết hạn.");
  if (user.locked) throw accountLocked();
  const problem = passwordProblem(password, user);
  if (problem) throw validationError({ password: problem });
  await setPassword(user, password as string);
  res.json({ data: await signIn(req, user) });
});
