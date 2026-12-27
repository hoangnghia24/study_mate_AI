import nodemailer from "nodemailer";
import { config } from "../config.js";

/** Gửi email qua SMTP_URL (tùy chọn). Không cấu hình thì quản trị viên tạo link đặt lại mật khẩu trên web. */
export const canSendMail = Boolean(config.smtpUrl);

export async function sendResetMail(to: string, name: string, link: string) {
  await nodemailer.createTransport(config.smtpUrl).sendMail({
    from: config.mailFrom,
    to,
    subject: "Đặt lại mật khẩu StudyMate AI",
    text: `Chào ${name},\n\nMở liên kết sau để đặt mật khẩu mới (dùng một lần, hết hạn sau 1 giờ):\n${link}\n\nNếu bạn không yêu cầu, hãy bỏ qua email này.`,
  });
}
