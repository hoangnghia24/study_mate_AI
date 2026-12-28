import { readFileSync } from "node:fs";

const PASSWORD_MIN = 8;
/** bcrypt chỉ dùng 72 byte đầu, dài hơn thì phần sau không có tác dụng. */
const PASSWORD_MAX_BYTES = 72;

const common = new Set(
  readFileSync(new URL("../../data/common-passwords.txt", import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#")),
);

/** Từ gốc hay được ghép thêm số hoặc ký hiệu ở cuối: matkhau2026, Admin@1... */
const WEAK_WORDS = new Set(["matkhau", "password", "admin", "administrator", "qwerty", "studymate", "sinhvien", "hocsinh", "vietnam", "iloveyou", "anhyeuem", "emyeuanh"]);

/** Chữ thường, không dấu, không khoảng trắng: "Mật khẩu" → "matkhau". */
const simplify = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/\s+/g, "");

/** Mọi ký tự giống nhau hoặc liền nhau theo thứ tự: 11111111, 12345678, hgfedcba. */
function isSequence(text: string) {
  const steps = new Set(Array.from(text.slice(1), (char, i) => char.charCodeAt(0) - text.charCodeAt(i)));
  return steps.size === 1 && Math.abs([...steps][0]) <= 1;
}

/**
 * Trả về lý do mật khẩu không dùng được, hoặc null nếu dùng được.
 * Theo hướng dẫn NIST SP 800-63B: chặn mật khẩu phổ biến và dễ đoán, không bắt buộc phải có chữ hoa hay ký hiệu.
 */
export function passwordProblem(password: unknown, owner: { name?: string; email?: string } = {}): string | null {
  if (typeof password !== "string" || password.length < PASSWORD_MIN) return `Mật khẩu cần ít nhất ${PASSWORD_MIN} ký tự.`;
  if (Buffer.byteLength(password) > PASSWORD_MAX_BYTES) return `Mật khẩu quá dài (tối đa ${PASSWORD_MAX_BYTES} ký tự không dấu).`;
  const simple = simplify(password);
  if (common.has(password.toLowerCase()) || common.has(simple) || isSequence(simple) || WEAK_WORDS.has(simple.replace(/[^a-z]+$/, ""))) {
    return "Mật khẩu này quá phổ biến, rất dễ bị đoán. Hãy chọn mật khẩu khác.";
  }
  const own = [owner.name, owner.email, owner.email?.split("@")[0]].map((text) => simplify(text ?? "")).filter((text) => text.length >= 4);
  // Chỉ là tên hoặc email, có thể kèm vài số hay ký hiệu ở cuối.
  if (own.some((text) => simple.startsWith(text) && simple.length - text.length < PASSWORD_MIN)) {
    return "Mật khẩu không được là tên hoặc email của bạn.";
  }
  return null;
}
