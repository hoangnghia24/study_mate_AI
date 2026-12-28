import { model, Schema } from "mongoose";

/**
 * Đăng ký đang chờ nhập mã gửi qua email; tài khoản chỉ được tạo khi mã đúng.
 * Mỗi lần gửi mã là một bản ghi riêng, nên người khác đăng ký cùng email không thay được mật khẩu của lần đang chờ.
 */
const pendingSignupSchema = new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true },
  passwordHash: { type: String, required: true },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const PendingSignup = model("PendingSignup", pendingSignupSchema);
