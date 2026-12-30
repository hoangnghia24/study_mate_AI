/**
 * Hạ tầng test: MongoDB chạy trong bộ nhớ (mongodb-memory-server) và một Ollama giả lập
 * trả JSON đúng schema, để test chạy được trên mọi máy mà không cần tải model AI.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

/** "repeat": AI hỏi lặp lại cùng các câu (giống ghi chú ngắn đã hết ý để hỏi). */
export type MockMode = "ok" | "invalid" | "down" | "repeat";
export const ollama = {
  mode: "ok" as MockMode,
  calls: [] as { system: string; content: string; numCtx?: number }[],
  /** Chạy một lần trước khi "AI" trả lời lượt tiếp theo (giả lập người dùng thao tác trong lúc chờ AI). */
  /** Model giả có đọc được ảnh không (PDF scan). */
  vision: false,
  /** Số đoạn đã được tạo vector. */
  embedded: 0,
  /** Máy chưa tải model embedding. */
  noEmbedding: false,
  /** Câu trích AI đưa ra cho câu thứ i. null: chép đúng dòng đầu của ghi chú. */
  quote: null as null | ((i: number) => string),
  /** Sửa câu trắc nghiệm thứ i mà AI giả trả về (để giả lập câu hỏng). */
  editChoice: null as null | ((q: FakeChoice, i: number) => FakeChoice),
  beforeReply: null as null | (() => Promise<unknown>),
};

type FakeChoice = { question: string; options: { key: string; text: string }[]; correctKey: string; explanation: string };

let questionCounter = 0;

type FakeSchema = { minItems?: number; enum?: string[]; items?: { properties?: Record<string, FakeSchema> } };

/** Các dòng "Ý 1: ...", "Ý 2: ..." để AI giả chép ra câu đúng/sai và điền từ (hai dạng này phải có thật trong ghi chú). */
export const FACT_LINES = Array.from({ length: 60 }, (_, i) => `Ý ${i + 1}: TCP là giao thức hướng kết nối.`);

/** Một câu giả đúng dạng mà schema yêu cầu. */
function fakeQuestion(fields: Record<string, FakeSchema>, i: number) {
  const n = ollama.mode === "repeat" ? `lặp ${i}` : `số ${++questionCounter}`;
  const fact = FACT_LINES[(ollama.mode === "repeat" ? i : questionCounter) % FACT_LINES.length];
  if (fields.fact) return { fact, wrongVersion: fact.replace("hướng kết nối", "phi trạng thái") };
  if (fields.sentence) return { sentence: fact, answer: "hướng kết nối", alternatives: ["connection-oriented"] };
  if (!fields.options) return { question: `Vì sao có ý ${n}?`, answer: "Vì TCP cần thiết lập kết nối trước." };
  const choice = {
    question: ollama.mode === "repeat" ? `Câu ${n}?` : `Câu hỏi ${n}?`,
    // Lựa chọn đúng có chữ "Đúng" để test tìm được đáp án sau khi backend xáo thứ tự lựa chọn.
    options: ["A", "B", "C", "D"].map((key) => ({ key, text: key === "ABCD"[i % 4] ? `Đúng ${i}` : `Sai ${key}` })),
    correctKey: "ABCD"[i % 4],
    explanation: "Giải thích ngắn.",
  };
  return ollama.editChoice?.(choice, i) ?? choice;
}

function fakeAnswer(format: { properties: Record<string, FakeSchema> }) {
  const props = format.properties;
  const sent = ollama.calls.at(-1)?.content ?? "";
  const firstLine = sent.replace(/^(GHI CHÚ:|\[GHI CHÚ 1: .*\])\n/, "").split("\n")[0];
  const quote = (i: number) => (ollama.quote ? ollama.quote(i) : firstLine);
  if (props.title) return { title: "Tài liệu thử", points: ["Ý một.", "Ý hai.", "Ý ba.", "Ý bốn.", "Ý năm."] };
  if (props.questions) {
    // Trả đúng số câu backend yêu cầu, câu hỏi không trùng giữa các lượt.
    return {
      questions: Array.from({ length: props.questions.minItems ?? 5 }, (_, i) => ({
        quote: quote(i),
        // Quiz phần yếu chỉ được chọn trong các chủ đề đã cho; còn lại xen kẽ hai chủ đề.
        topic: (props.questions.items?.properties?.topic?.enum ?? ["Bắt tay ba bước", "Truyền dữ liệu"])[i % 2] ?? props.questions.items!.properties!.topic.enum![0],
        ...fakeQuestion(props.questions.items!.properties!, i),
      })),
    };
  }
  // Chấm câu trả lời ngắn: có chữ "thiết lập" thì cho là đúng ý.
  if (props.verdict) {
    const good = sent.split("NGƯỜI HỌC TRẢ LỜI:")[1].includes("thiết lập");
    return { studentMeaning: "…", verdict: good ? "đúng" : "thiếu", feedback: good ? "Đủ ý." : "Thiếu ý chính." };
  }
  // Xếp chủ đề cho câu hỏi cũ: danh sách tên. Lộ trình ôn cũng có topics nhưng mỗi mục là một đối tượng, xử lý ở dưới.
  if (props.topics && !props.topics.items?.properties) return { topics: Array.from({ length: props.topics.minItems! }, () => "Chủ đề AI xếp") };
  if (props.cards) {
    return {
      cards: Array.from({ length: props.cards.minItems ?? 10 }, (_, i) => ({ front: `Khái niệm ${i + 1}?`, back: `Định nghĩa ${i + 1}.` })),
    };
  }
  // Lộ trình ôn: mỗi lần đọc 2 chủ đề; xếp thành 2 chặng, bỏ sót chủ đề cuối; trang web "lạc đề" thì không liên quan.
  if (props.topics) {
    const n = ollama.calls.length;
    // Chỉ "đọc" dòng đầu của tài liệu, như model nhỏ hay bỏ sót các mục sau.
    const firstLine = ollama.calls.at(-1)!.content.split("\n")[2];
    return {
      topics: ["A", "B"].map((x) => ({ title: `Chủ đề ${n}${x}`, points: [`Ý ${n}${x} thứ nhất của phần này.`, firstLine], keyword: `giao thức ${n}${x}, TCP`, keywordEn: `protocol ${n}${x}` })),
    };
  }
  if (props.stages) {
    const count = ollama.calls.at(-1)!.content.split("\n").length;
    const numbers = Array.from({ length: count - 1 }, (_, i) => i + 1);
    return { stages: [{ title: "Nền tảng", goal: "Nắm khái niệm.", topics: numbers.slice(0, 2) }, { title: "Nâng cao", goal: "Vận dụng.", topics: [1, 99, ...numbers.slice(2)] }] };
  }
  if (props.terms) {
    return { terms: Array.from({ length: props.terms.minItems ?? 1 }, (_, i) => ({ term: `thuật ngữ ${i + 1}`, termEn: `term ${i + 1}` })) };
  }
  if (props.relevant) {
    return ollama.calls.at(-1)?.content.includes("LẠC ĐỀ") ? { relevant: false, points: [] } : { relevant: true, points: ["Ví dụ thực tế từ trang web."] };
  }
  if (props.text) return { text: "Trang scan: giao thức TCP là giao thức hướng kết nối, bắt tay ba bước." };
  // Hỏi đáp trên cả môn: chỉ dùng ghi chú đứng đầu (đoạn gần câu hỏi nhất).
  if (props.notes) return { quotes: [quote(0)], answer: "Trả lời từ ghi chú thứ nhất.", found: true, notes: [1, 99] };
  // Hỏi đáp: câu hỏi có chữ "ngoài lề" thì giả lập ghi chú không có thông tin.
  if (props.answer) {
    const off = sent.includes("ngoài lề");
    return off ? { quotes: [], answer: "Ghi chú không đề cập nội dung này.", found: false } : { quotes: [quote(0)], answer: "TCP/IP có bốn tầng.", found: true };
  }
  return { points: ["Ý chính thứ nhất.", "Ý chính thứ hai.", "Ý chính thứ ba."] };
}

function startMockOllama(): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", async () => {
      if (ollama.mode === "down") {
        res.statusCode = 500;
        res.end("model not found");
        return;
      }
      const request = JSON.parse(body);
      if (req.url === "/api/show") {
        res.end(JSON.stringify({ capabilities: ollama.vision ? ["completion", "vision"] : ["completion"] }));
        return;
      }
      // Vector giả: đếm số lần xuất hiện của vài từ khóa, đủ để tìm được ghi chú có từ trong câu hỏi.
      if (req.url === "/api/embed") {
        if (ollama.noEmbedding) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "model not found" }));
          return;
        }
        ollama.embedded += request.input.length;
        const words = ["tcp", "http", "chuỗi", "cây"];
        res.end(JSON.stringify({ embeddings: request.input.map((t: string) => [0.01, ...words.map((w) => t.toLowerCase().split(w).length - 1)]) }));
        return;
      }
      ollama.calls.push({
        system: request.messages[0].content,
        content: request.messages[1].content,
        numCtx: request.options?.num_ctx,
      });
      const hook = ollama.beforeReply;
      ollama.beforeReply = null;
      await hook?.();
      const content = ollama.mode === "invalid" ? '{"points": []}' : JSON.stringify(fakeAnswer(request.format));
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ message: { content } }));
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

/** Khởi động Mongo + Ollama giả, trả về app Express (import sau khi đặt biến môi trường). */
export async function setup() {
  const mongo = await MongoMemoryServer.create();
  const ai = await startMockOllama();
  process.env.MONGODB_URI = mongo.getUri();
  process.env.OLLAMA_BASE_URL = `http://127.0.0.1:${(ai.address() as AddressInfo).port}`;
  process.env.OLLAMA_MODEL = "mock-model";
  process.env.JWT_SECRET = "test-only-secret-0123456789-abcdefghij";
  await mongoose.connect(mongo.getUri());
  const { app } = await import("../src/app.js");
  return {
    app,
    async teardown() {
      await mongoose.disconnect();
      await mongo.stop();
      ai.close();
    },
  };
}

/** Tạo file PDF hợp lệ có `pages` trang, mỗi trang vài dòng chữ (không cần thư viện ngoài). */
export function makePdf(pages: number, linesPerPage = 40): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body); // trả về số hiệu object (bắt đầu từ 1)
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("PAGES_PLACEHOLDER");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids: number[] = [];
  for (let p = 1; p <= pages; p++) {
    const lines = Array.from({ length: linesPerPage }, (_, i) => `(Page ${p} line ${i}: routing switching transport layer) Tj T*`).join(" ");
    const stream = `BT /F1 10 Tf 12 TL 40 800 Td ${lines} ET`;
    const contentId = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`));
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${pages} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}
