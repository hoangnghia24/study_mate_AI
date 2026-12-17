import cors from "cors";
import express from "express";
import mongoose from "mongoose";
import multer from "multer";
import { AiError } from "./ai/index.js";
import { config } from "./config.js";
import { adminRouter } from "./routes/admin.js";
import { authRouter } from "./routes/auth.js";
import { filesRouter, IMAGE_MAX_MB } from "./routes/files.js";
import { notesRouter } from "./routes/notes.js";
import { noteToolsRouter } from "./routes/noteTools.js";
import { quizzesRouter } from "./routes/quizzes.js";
import { reviewRouter } from "./routes/review.js";
import { statsRouter } from "./routes/stats.js";
import { subjectsRouter } from "./routes/subjects.js";
import { requireAuth, requireRole } from "./utils/auth.js";
import { ApiError } from "./utils/http.js";

export const app = express();

app.use(cors({ origin: config.frontendOrigins }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/v1/health", (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    data: { status: connected ? "ok" : "degraded", database: connected ? "connected" : "disconnected" },
  });
});

app.use("/api/v1/auth", authRouter);
// Hình ảnh trong ghi chú: tải lên cần đăng nhập, xem thì không.
app.use("/api/v1/files", filesRouter);
// Ghi chú, môn học, quiz: mọi tài khoản đã đăng nhập (admin cũng dùng được), mỗi người thấy dữ liệu của mình.
const learner = [requireAuth];
app.use("/api/v1/subjects", learner, subjectsRouter);
app.use("/api/v1/notes", learner, notesRouter, noteToolsRouter);
app.use("/api/v1/review", learner, reviewRouter);
app.use("/api/v1/quizzes", learner, quizzesRouter);
app.use("/api/v1/stats", learner, statsRouter);
// Admin: thêm trang thống kê toàn trang và quản lý tài khoản.
app.use("/api/v1/admin", requireAuth, requireRole("admin"), adminRouter);

app.use((_req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Không tìm thấy đường dẫn.", details: null } });
});

const aiStatus = { AI_INVALID_OUTPUT: 502, AI_UNAVAILABLE: 503, AI_TIMEOUT: 504 } as const;

app.use(
  (error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error instanceof ApiError) {
      res.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
      return;
    }
    if (error instanceof AiError) {
      res.status(aiStatus[error.code]).json({ error: { code: error.code, message: error.message, details: null } });
      return;
    }
    if (error instanceof multer.MulterError) {
      const isImage = error.field === "file" && _req.path.startsWith("/api/v1/files");
      const maxMb = isImage ? IMAGE_MAX_MB : config.pdfMaxMb;
      const message = error.code === "LIMIT_FILE_SIZE" ? `File ${isImage ? "ảnh" : "PDF"} tối đa ${maxMb} MB.` : "File tải lên không hợp lệ.";
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message, details: { file: message } } });
      return;
    }
    if (error instanceof SyntaxError) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "JSON không hợp lệ.", details: null } });
      return;
    }
    console.error("API request failed:", error);
    res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Đã xảy ra lỗi phía máy chủ.", details: null } });
  },
);
