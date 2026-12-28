import nodemailer from "nodemailer";
import { config } from "../config.js";

/** Gửi email qua SMTP_URL (tùy chọn). Không cấu hình thì quản trị viên tạo link đặt lại mật khẩu trên web. */
export const canSendMail = Boolean(config.smtpUrl);

async function send(to: string, subject: string, text: string) {
  const transport = nodemailer.createTransport({ url: config.smtpUrl, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
  await transport.sendMail({ from: config.mailFrom, to, subject, text });
}

export const sendResetMail = (to: string, name: string, link: string) =>
  send(to, "Đặt lại mật khẩu StudyMate AI", `Chào ${name},\n\nMở liên kết sau để đặt mật khẩu mới (dùng một lần, hết hạn sau 1 giờ):\n${link}\n\nNếu bạn không yêu cầu, hãy bỏ qua email này.`);

/** Không ghi họ tên trong thư: người lạ có thể nhập họ tên tùy ý rồi mượn máy chủ gửi tới email của người khác. */
export const sendSignupCode = (to: string, code: string, minutes: number) =>
  send(to, "Mã xác minh đăng ký StudyMate AI", `Mã xác minh của bạn là: ${code}\n\nMã có hạn ${minutes} phút. Không đưa mã này cho bất kỳ ai.\n\nNếu bạn không đăng ký StudyMate AI, hãy bỏ qua email này.`);

export const sendAlreadyRegistered = (to: string) =>
  send(to, "Bạn đã có tài khoản StudyMate AI", `Có người vừa đăng ký StudyMate AI bằng email này, nhưng email đã có tài khoản.\n\nNếu là bạn, hãy đăng nhập, hoặc bấm "Quên mật khẩu?" tại:\n${config.frontendOrigins[0]}/login\n\nNếu không phải bạn, hãy bỏ qua email này.`);
