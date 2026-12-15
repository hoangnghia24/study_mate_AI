import "dotenv/config";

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

export const config = {
  port: getPort(process.env.PORT),
  mongoUri:
    process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/study_mate",
  frontendOrigins,
  ollamaBaseUrl: getLocalOllamaUrl(process.env.OLLAMA_BASE_URL),
  ollamaModel: process.env.OLLAMA_MODEL ?? "qwen2.5:3b",
  // PDF nặng: dung lượng tối đa (MB) và số phần tối đa AI đọc (mỗi phần ~1 lần gọi AI).
  pdfMaxMb: getPositiveInt("PDF_MAX_MB", 50),
  pdfMaxParts: getPositiveInt("PDF_MAX_PARTS", 6),
};
