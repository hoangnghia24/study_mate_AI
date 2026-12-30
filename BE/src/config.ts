import "dotenv/config";
import { fileURLToPath } from "node:url";
import { getJwtSecret } from "./utils/jwtSecret.js";

function getPort(value: string | undefined): number {
  const port = Number(value ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }
  return port;
}

function getLocalOllamaUrl(value: string | undefined): URL {
  const url = new URL(value ?? "http://127.0.0.1:11434");
  const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
  if (url.protocol !== "http:" || !localHosts.has(url.hostname)) {
    throw new Error("OLLAMA_BASE_URL must use HTTP on a loopback address");
  }
  return url;
}

const frontendOrigins = (process.env.FRONTEND_ORIGIN ?? "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

if (frontendOrigins.length === 0) {
  throw new Error("FRONTEND_ORIGIN must contain at least one origin");
}

function getPositiveInt(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a positive integer`);
  return value;
}

/** Địa chỉ SearXNG tự chạy (thường là http://127.0.0.1:8080). */
function getSearxngUrl(value: string | undefined): URL | null {
  if (!value) return null;
  const url = new URL(value.endsWith("/") ? value : `${value}/`);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("SEARXNG_URL must be an http(s) address");
  return url;
}

export const config = {
  port: getPort(process.env.PORT),
  // Địa chỉ nghe. Không đặt thì nghe trên mọi mạng; chạy sau proxy cùng máy thì đặt 127.0.0.1.
  host: process.env.HOST || undefined,
  mongoUri:
    process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/study_mate",
  frontendOrigins,
  ollamaBaseUrl: getLocalOllamaUrl(process.env.OLLAMA_BASE_URL),
  ollamaModel: process.env.OLLAMA_MODEL ?? "qwen2.5:3b",
  // Model tạo vector ngữ nghĩa cho "Hỏi AI theo môn".
  ollamaEmbedModel: process.env.OLLAMA_EMBED_MODEL ?? "qwen3-embedding:0.6b",
  // Khóa ký token đăng nhập. Chưa đặt JWT_SECRET thì tự tạo và lưu ở BE/.jwt-secret.
  jwtSecret: getJwtSecret(process.env, fileURLToPath(new URL("../.jwt-secret", import.meta.url))),
  // PDF nặng: dung lượng tối đa (MB) và số phần tối đa AI đọc (mỗi phần ~12.000 ký tự, ~1 lần gọi AI).
  // 40 phần ≈ 480.000 ký tự: đủ đọc hết PDF ~100–200 trang; sách dài hơn thì đọc 40 đoạn rải đều.
  pdfMaxMb: getPositiveInt("PDF_MAX_MB", 50),
  pdfMaxParts: getPositiveInt("PDF_MAX_PARTS", 40),
  // PDF ảnh scan: số trang tối đa nhờ AI đọc chữ trong ảnh (mỗi trang một lần gọi AI).
  ocrMaxPages: getPositiveInt("OCR_MAX_PAGES", 30),
  // Lộ trình ôn: số phần tài liệu tối đa AI đọc (mỗi phần ~6.000 ký tự, một lần gọi AI) và số trang web tóm tắt cho mỗi chặng.
  // Máy mạnh hơn thì tăng hai số này và đổi OLLAMA_MODEL.
  roadmapMaxParts: getPositiveInt("ROADMAP_MAX_PARTS", 20),
  webSourcesPerStage: getPositiveInt("WEB_SOURCES_PER_STAGE", 3),
  // Tìm thông tin thêm trên mạng: mặc định Wikipedia (không cần khóa). Có TAVILY_API_KEY hoặc SEARXNG_URL thì tìm trên cả web.
  webSearchOff: process.env.WEB_SEARCH === "off",
  tavilyApiKey: process.env.TAVILY_API_KEY ?? "",
  searxngUrl: getSearxngUrl(process.env.SEARXNG_URL),
  // Gửi email đặt lại mật khẩu và mã xác minh khi đăng ký (tùy chọn), dạng smtps://user:pass@smtp.example.com:465.
  smtpUrl: process.env.SMTP_URL ?? "",
  mailFrom: process.env.MAIL_FROM ?? "StudyMate AI <no-reply@studymate.local>",
};
