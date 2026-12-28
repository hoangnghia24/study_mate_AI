import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

/** Các khóa nằm sẵn trong mã nguồn công khai: ai biết cũng tự ký được token đăng nhập của bất kỳ ai. */
const PUBLIC_SECRETS = new Set(["", "doi-chuoi-nay-thanh-chuoi-bi-mat", "study-mate-dev-secret"]);

/** Khóa ký token đăng nhập. Chưa đặt JWT_SECRET (hoặc để nguyên giá trị mẫu) thì tự tạo khóa ngẫu nhiên và lưu vào `file`. */
export function getJwtSecret(env: { JWT_SECRET?: string; NODE_ENV?: string }, file: string): string {
  const secret = (env.JWT_SECRET ?? "").trim();
  if (!PUBLIC_SECRETS.has(secret)) {
    if (secret.length < 32) console.warn("JWT_SECRET is shorter than 32 characters and can be guessed. Use a longer random value.");
    return secret;
  }
  if (env.NODE_ENV === "production") throw new Error("JWT_SECRET is required in production and must not be the example value");
  try {
    // "wx": không ghi đè khóa đã có.
    writeFileSync(file, randomBytes(48).toString("base64url"), { flag: "wx", mode: 0o600 });
    console.log(`JWT_SECRET is not set. Created a random one in ${file}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const saved = readFileSync(file, "utf8").trim();
  if (saved.length < 32) throw new Error(`${file} is damaged. Delete it and start again.`);
  return saved;
}
