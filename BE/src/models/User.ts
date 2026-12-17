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
  },
  { timestamps: true },
);

export const User = model("User", userSchema);
export type UserDoc = InstanceType<typeof User>;
