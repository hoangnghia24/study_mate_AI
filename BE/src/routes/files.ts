import express, { Router } from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { requireAuth } from "../utils/auth.js";
import { validationError } from "../utils/http.js";

/** Thư mục lưu hình ảnh chèn vào ghi chú (mặc định BE/uploads/images). */
export const IMAGE_DIR = resolve(process.env.UPLOAD_DIR ?? "uploads", "images");
export const IMAGE_MAX_MB = 5;
mkdirSync(IMAGE_DIR, { recursive: true });

/** Nhận diện ảnh theo byte đầu file, không tin đuôi file/Content-Type. */
function imageExt(buffer: Buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (buffer.subarray(0, 6).toString("latin1").startsWith("GIF8")) return "gif";
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: IMAGE_MAX_MB * 1024 * 1024, files: 1 } });

export const filesRouter = Router();

/** Tải ảnh lên (multipart: file) → { url } dạng /files/<tên ngẫu nhiên>, frontend chèn vào ghi chú. */
filesRouter.post("/images", requireAuth, upload.single("file"), async (req, res) => {
  const ext = req.file ? imageExt(req.file.buffer) : null;
  if (!req.file || !ext) throw validationError({ file: "Chỉ hỗ trợ ảnh PNG, JPG, GIF hoặc WEBP." });
  const name = `${randomUUID()}.${ext}`;
  await writeFile(join(IMAGE_DIR, name), req.file.buffer);
  res.status(201).json({ data: { url: `/files/${name}` } });
});

// Xem ảnh không cần đăng nhập (thẻ <img> không gửi token); tên file ngẫu nhiên nên không đoán được.
filesRouter.use(
  express.static(IMAGE_DIR, {
    index: false,
    dotfiles: "deny",
    maxAge: "30d",
    setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff"),
  }),
);
