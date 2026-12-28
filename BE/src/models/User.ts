import { model, Schema } from "mongoose";

/** Tài khoản: role "user" dùng ghi chú/quiz, role "admin" chỉ xem thống kê và quản lý tài khoản. */
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ["user", "admin"], default: "user" },
    // Tài khoản bị khóa không đăng nhập và không gọi API được.
    locked: { type: Boolean, default: false },
    lastLoginAt: { type: Date, default: null },
    // Tăng khi đổi mật khẩu để mọi token đăng nhập cũ mất hiệu lực.
    tokenVersion: { type: Number, default: 0 },
    // Quên mật khẩu: chỉ lưu mã băm của token trong link; resetRequestedAt để quản trị viên biết ai đang chờ.
    resetTokenHash: { type: String, default: null },
    resetExpiresAt: { type: Date, default: null },
    resetRequestedAt: { type: Date, default: null },
    // Mật khẩu đặt từ trước không đạt yêu cầu hiện tại: web nhắc đổi.
    weakPassword: { type: Boolean, default: false },
    // Xác thực hai bước: totpSecret có giá trị là đang bật; totpPending là khóa đang cài đặt, chưa xác nhận.
    totpSecret: { type: String, default: null },
    totpPending: { type: String, default: null },
    // Bước thời gian của mã vừa dùng, để một mã không dùng lại được.
    totpLastStep: { type: Number, default: 0 },
    // Mã khôi phục dùng một lần (chỉ lưu mã băm).
    recoveryCodeHashes: { type: [String], default: [] },
  },
  { timestamps: true },
);

export const User = model("User", userSchema);
export type UserDoc = InstanceType<typeof User>;
