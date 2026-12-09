import cors from "cors";
import express from "express";
import mongoose from "mongoose";
import { config } from "./config.js";
import { ChatMessage } from "./models/ChatMessage.js";
import {
  generateStudyReply,
  OllamaServiceError,
} from "./services/ollama.js";

export const app = express();

app.use(cors({ origin: config.frontendOrigins }));
app.use(express.json({ limit: "10kb" }));

app.get("/api/health", (_req, res) => {
  const databaseConnected = mongoose.connection.readyState === 1;
  res.status(databaseConnected ? 200 : 503).json({
    status: databaseConnected ? "ok" : "degraded",
    database: databaseConnected ? "connected" : "disconnected",
  });
});

app.post("/api/chat", async (req, res) => {
  const message: unknown = req.body?.message;
  if (typeof message !== "string" || message.trim().length === 0) {
    res.status(400).json({ error: "message phải là chuỗi không được để trống." });
    return;
  }
  if (message.trim().length > 4000) {
    res.status(400).json({ error: "message không được vượt quá 4000 ký tự." });
    return;
  }

  const reply = await generateStudyReply(message.trim());
  const savedMessage = await ChatMessage.create({
    userMessage: message.trim(),
    assistantMessage: reply,
  });

  res.status(201).json({
    id: savedMessage.id,
    message: message.trim(),
    reply,
    createdAt: savedMessage.createdAt,
  });
});

app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    if (error instanceof OllamaServiceError) {
      console.error(error.message, error.cause);
      res.status(502).json({ error: error.message });
      return;
    }

    console.error("API request failed:", error);
    res.status(500).json({ error: "Đã xảy ra lỗi phía máy chủ." });
  },
);
