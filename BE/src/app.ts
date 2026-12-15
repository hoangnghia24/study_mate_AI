import cors from "cors";
import express from "express";
import mongoose from "mongoose";
import multer from "multer";
import { AiError } from "./ai/index.js";
import { config } from "./config.js";
import { notesRouter } from "./routes/notes.js";
import { quizzesRouter } from "./routes/quizzes.js";
import { statsRouter } from "./routes/stats.js";
import { subjectsRouter } from "./routes/subjects.js";
import { ApiError } from "./utils/http.js";

export const app = express();

app.use(cors({ origin: config.frontendOrigins }));
app.use(express.json({ limit: "100kb" }));

app.get("/api/v1/health", (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    data: { status: connected ? "ok" : "degraded", database: connected ? "connected" : "disconnected" },
  });
});

app.use("/api/v1/subjects", subjectsRouter);
app.use("/api/v1/notes", notesRouter);
app.use("/api/v1/quizzes", quizzesRouter);
app.use("/api/v1/stats", statsRouter);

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
      const message = error.code === "LIMIT_FILE_SIZE" ? `File PDF tối đa ${config.pdfMaxMb} MB.` : "File tải lên không hợp lệ.";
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
