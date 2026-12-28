/** Mã xác thực hai bước (TOTP, RFC 6238): SHA-1, 6 chữ số, đổi sau mỗi 30 giây, như Google Authenticator. */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const STEP_SECONDS = 30;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function toBase32(bytes: Buffer) {
  const bits = Array.from(bytes, (byte) => byte.toString(2).padStart(8, "0")).join("");
  return (bits.match(/.{1,5}/g) ?? []).map((chunk) => BASE32[parseInt(chunk.padEnd(5, "0"), 2)]).join("");
}

function fromBase32(text: string) {
  const bits = Array.from(text, (char) => BASE32.indexOf(char).toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
}

export const newTotpSecret = () => toBase32(randomBytes(20));

const currentStep = () => Math.floor(Date.now() / 1000 / STEP_SECONDS);

export function totpCode(secret: string, step = currentStep()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac("sha1", fromBase32(secret)).update(counter).digest();
  const offset = hash[hash.length - 1] & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/**
 * Trả về bước thời gian khớp với mã (chấp nhận đồng hồ lệch ±30 giây), hoặc null nếu sai.
 * Bên gọi lưu bước này lại để mỗi mã chỉ dùng được một lần.
 */
export function matchTotp(secret: string, code: string): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const now = currentStep();
  return [now, now - 1, now + 1].find((step) => timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code))) ?? null;
}

/** Địa chỉ nằm trong mã QR để ứng dụng xác thực quét. */
export const totpUri = (secret: string, email: string) =>
  `otpauth://totp/${encodeURIComponent(`StudyMate AI:${email}`)}?secret=${secret}&issuer=${encodeURIComponent("StudyMate AI")}`;

/** Mã khôi phục dùng một lần, dạng ABCDE-FGH23. */
export const newRecoveryCodes = () =>
  Array.from({ length: 10 }, () => toBase32(randomBytes(7)).slice(0, 10).replace(/^(.{5})/, "$1-"));
