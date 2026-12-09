import { config } from "../config.js";

type OllamaChatResponse = {
  message?: {
    content?: unknown;
  };
};

export class OllamaServiceError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "OllamaServiceError";
  }
}

export async function generateStudyReply(message: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(new URL("/api/chat", config.ollamaBaseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        model: config.ollamaModel,
        stream: false,
        messages: [
          {
            role: "system",
            content:
              "Bạn là trợ lý học tập hữu ích. Hãy trả lời bằng tiếng Việt, trừ khi người dùng yêu cầu ngôn ngữ khác.",
          },
          { role: "user", content: message },
        ],
      }),
    });
  } catch (error) {
    throw new OllamaServiceError(
      "Không kết nối được Ollama local. Hãy kiểm tra dịch vụ và mô hình.",
      { cause: error },
    );
  }

  if (!response.ok) {
    const details = await response.text();
    throw new OllamaServiceError(
      `Ollama trả về HTTP ${response.status}: ${details}`,
    );
  }

  const result = (await response.json()) as OllamaChatResponse;
  const reply = result.message?.content;
  if (typeof reply !== "string" || reply.trim().length === 0) {
    throw new OllamaServiceError("Ollama trả về nội dung phản hồi không hợp lệ.");
  }
  return reply.trim();
}
