/**
 * Tạo tài khoản quản trị (đăng ký trên web luôn là người học):
 *   npm run create-admin -- email@quan.tri matkhau "Họ tên"
 * Email đã tồn tại thì đặt lại mật khẩu và chuyển tài khoản đó thành quản trị.
 */
import mongoose from "mongoose";
import { config } from "./config.js";
import { User } from "./models/User.js";
import { hashPassword } from "./utils/auth.js";

async function createAdmin() {
  const [email, password, name = "Quản trị viên"] = process.argv.slice(2);
  if (!email || !password || password.length < 6) {
    throw new Error('Cách dùng: npm run create-admin -- email@quan.tri matkhau "Họ tên" (mật khẩu ≥ 6 ký tự)');
  }
  await mongoose.connect(config.mongoUri);
  const passwordHash = await hashPassword(password);
  const existing = await User.findOne({ email: email.trim().toLowerCase() });
  if (existing) {
    existing.set({ role: "admin", passwordHash, locked: false });
    await existing.save();
    console.log(`Đã chuyển ${existing.email} thành tài khoản quản trị và đặt lại mật khẩu.`);
  } else {
    await User.create({ name, email: email.trim(), passwordHash, role: "admin" });
    console.log(`Đã tạo tài khoản quản trị ${email}.`);
  }
}

createAdmin()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
