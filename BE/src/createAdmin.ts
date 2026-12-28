/**
 * Tạo tài khoản quản trị (đăng ký trên web luôn là người học):
 *   npm run create-admin -- email@quan.tri matkhau "Họ tên"
 * Email đã tồn tại thì đặt lại mật khẩu, tắt xác thực hai bước và chuyển tài khoản đó thành quản trị.
 */
import mongoose from "mongoose";
import { config } from "./config.js";
import { User } from "./models/User.js";
import { clearTwoFactor, hashPassword, setPassword } from "./utils/auth.js";
import { passwordProblem } from "./utils/passwordPolicy.js";

async function createAdmin() {
  const [email, password, name = "Quản trị viên"] = process.argv.slice(2);
  if (!email || !password) {
    throw new Error('Cách dùng: npm run create-admin -- email@quan.tri matkhau "Họ tên"');
  }
  const problem = passwordProblem(password, { name, email });
  if (problem) throw new Error(problem);
  await mongoose.connect(config.mongoUri);
  const existing = await User.findOne({ email: email.trim().toLowerCase() });
  if (existing) {
    existing.set({ role: "admin", locked: false });
    clearTwoFactor(existing);
    await setPassword(existing, password);
    console.log(`Đã chuyển ${existing.email} thành tài khoản quản trị và đặt lại mật khẩu, tắt xác thực hai bước.`);
  } else {
    await User.create({ name, email: email.trim(), passwordHash: await hashPassword(password), role: "admin" });
    console.log(`Đã tạo tài khoản quản trị ${email}.`);
  }
}

createAdmin()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
