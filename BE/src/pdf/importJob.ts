/**
 * Nhập PDF nặng chạy nền (job), để request không bị treo nhiều phút.
 *
 * - Đọc chữ theo từng lô nhỏ trang và nhường event loop giữa các lô → server vẫn trả lời request khác.
 * - Chia tài liệu thành tối đa PDF_MAX_PARTS phần rải đều theo số trang; mỗi phần chỉ đọc tới khi đủ
 *   ~8.000 ký tự → file 1.000 trang không phải trích hết chữ, AI vẫn thấy được cả tài liệu.
 * - AI rút ý chính từng phần (map), rồi gộp thành ý chính chung (reduce).
 * - Mỗi lúc chỉ xử lý 1 file để không làm quá tải laptop chạy Ollama; tối đa 3 file chờ.
 */
import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { PDFParse } from "pdf-parse";
import { AiError, extractKeyPoints, extractPartPoints, mergeKeyPoints } from "../ai/index.js";
import { config } from "../config.js";
import { Note } from "../models/Note.js";
import { ApiError } from "../utils/http.js";

/** Số ký tự mỗi phần gửi cho AI (vừa num_ctx 8192 của model local). */
export const PART_CHARS = 8000;
/** Số trang trích chữ mỗi lần, sau đó nhường event loop. */
const PAGES_PER_BATCH = 5;
/** Số job tối đa đang chạy + đang chờ. */
const MAX_JOBS_IN_QUEUE = 3;
/** Giữ trạng thái job trong bộ nhớ 30 phút để frontend hỏi lại. */
const JOB_TTL_MS = 30 * 60_000;
const NOTE_MAX_CHARS = 20000;

export type PdfPart = { fromPage: number; toPage: number; text: string };

export type PdfText = {
  totalPages: number;
  parts: PdfPart[];
  /** true nếu AI không đọc được toàn bộ chữ của tài liệu (đọc mẫu). */
  sampled: boolean;
};

const nextTick = () => new Promise<void>((resolve) => setImmediate(resolve));

function cleanText(text: string) {
  return text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Trích chữ từ PDF thành tối đa `maxParts` phần, mỗi phần ≤ PART_CHARS ký tự.
 * Phần nhỏ liền nhau được gộp lại để giảm số lần gọi AI.
 */
export async function readPdfParts(
  data: Uint8Array,
  maxParts: number,
  onProgress?: (done: number, total: number) => void,
): Promise<PdfText> {
  const parser = new PDFParse({ data });
  try {
    let totalPages: number;
    try {
      totalPages = (await parser.getInfo()).total;
    } catch {
      throw new ApiError(422, "PDF_UNREADABLE", "Không đọc được file PDF (file hỏng hoặc có mật khẩu).");
    }

    const sectionCount = Math.max(1, Math.min(maxParts, totalPages));
    const sections: PdfPart[] = [];
    let sampled = false;

    for (let s = 0; s < sectionCount; s++) {
      const from = Math.floor((s * totalPages) / sectionCount) + 1;
      const to = Math.floor(((s + 1) * totalPages) / sectionCount);
      let text = "";
      let page = from;
      while (page <= to && text.length < PART_CHARS) {
        const last = Math.min(to, page + PAGES_PER_BATCH - 1);
        try {
          const result = await parser.getText({ first: page, last, pageJoiner: "" });
          text += result.pages.map((p) => p.text).join("\n") + "\n";
        } catch (error) {
          // Trang lỗi thì bỏ qua, vẫn đọc các trang còn lại.
          console.warn(`Skip unreadable PDF pages ${page}-${last}:`, error instanceof Error ? error.message : error);
        }
        page = last + 1;
        await nextTick();
      }
      text = cleanText(text);
      if (page <= to || text.length > PART_CHARS) sampled = true;
      if (text) sections.push({ fromPage: from, toPage: page - 1, text: text.slice(0, PART_CHARS) });
      onProgress?.(s + 1, sectionCount);
    }

    // Gộp các phần ngắn liền nhau (ví dụ PDF mỏng) để AI đọc ít lần hơn.
    const parts: PdfPart[] = [];
    for (const section of sections) {
      const prev = parts.at(-1);
      if (prev && prev.text.length + section.text.length + 2 <= PART_CHARS) {
        prev.text += "\n\n" + section.text;
        prev.toPage = section.toPage;
      } else {
        parts.push({ ...section });
      }
    }
    return { totalPages, parts, sampled };
  } finally {
    await parser.destroy();
  }
}

type JobStatus = "queued" | "reading" | "analyzing" | "done" | "failed";

export type ImportJob = {
  id: string;
  fileName: string;
  status: JobStatus;
  /** Mô tả bước đang làm, hiển thị cho người dùng. */
  message: string;
  /** 0–100. */
  progress: number;
  noteId: string | null;
  error: { code: string; message: string } | null;
  createdAt: string;
};

type ImportInput = { filePath: string; fileName: string; subjectId: string; title?: string };

const jobs = new Map<string, ImportJob>();
let queue: Promise<void> = Promise.resolve();
let jobsInQueue = 0;

export function getImportJob(id: string) {
  return jobs.get(id) ?? null;
}

/** Đưa file vào hàng đợi, trả về job ngay để frontend theo dõi tiến độ. */
export function startImportJob(input: ImportInput): ImportJob {
  if (jobsInQueue >= MAX_JOBS_IN_QUEUE) {
    throw new ApiError(429, "PDF_BUSY", "Máy chủ đang xử lý nhiều file PDF, hãy thử lại sau ít phút.");
  }
  const job: ImportJob = {
    id: randomUUID(),
    fileName: input.fileName,
    status: "queued",
    message: jobsInQueue ? "Đang chờ file PDF trước xử lý xong..." : "Chuẩn bị đọc file...",
    progress: 0,
    noteId: null,
    error: null,
    createdAt: new Date().toISOString(),
  };
  jobs.set(job.id, job);
  jobsInQueue++;
  queue = queue.then(() => runJob(job, input));
  return job;
}

function update(job: ImportJob, status: JobStatus, message: string, progress: number) {
  Object.assign(job, { status, message, progress: Math.round(progress) });
}

async function runJob(job: ImportJob, input: ImportInput) {
  const startedAt = Date.now();
  try {
    update(job, "reading", "Đang đọc chữ trong file PDF...", 2);
    const data = new Uint8Array(await readFile(input.filePath));
    const pdf = await readPdfParts(data, config.pdfMaxParts, (done, total) =>
      update(job, "reading", `Đang đọc chữ trong file PDF (${done}/${total})...`, 2 + (18 * done) / total),
    );
    const textChars = pdf.parts.reduce((sum, part) => sum + part.text.length, 0);
    if (textChars < 50) {
      throw new ApiError(422, "PDF_NO_TEXT", "PDF không có đủ chữ để phân tích (có thể là file ảnh scan).");
    }

    const { parts } = pdf;
    let result: { title: string; points: string[]; model: string };
    const partPoints: string[][] = [];
    if (parts.length === 1) {
      update(job, "analyzing", "AI đang đọc tài liệu...", 25);
      result = await extractKeyPoints(parts[0].text);
    } else {
      for (const [i, part] of parts.entries()) {
        update(
          job,
          "analyzing",
          `AI đang đọc phần ${i + 1}/${parts.length} (trang ${part.fromPage}–${part.toPage})...`,
          20 + (70 * i) / (parts.length + 1),
        );
        partPoints.push(await extractPartPoints(part.text, i + 1, parts.length));
      }
      update(job, "analyzing", "AI đang tổng hợp ý chính của cả tài liệu...", 20 + (70 * parts.length) / (parts.length + 1));
      result = await mergeKeyPoints(partPoints);
    }

    update(job, "analyzing", "Đang lưu ghi chú...", 95);
    const note = await Note.create({
      title: (input.title || result.title).slice(0, 150),
      content: buildNoteContent(input.fileName, pdf, result.points, partPoints),
      subject: input.subjectId,
    });
    job.noteId = String(note._id);
    update(job, "done", "Hoàn tất!", 100);
    console.log(
      `Imported PDF "${input.fileName}" (${pdf.totalPages} pages, ${parts.length} parts) ` +
        `with ${result.model} in ${Math.round((Date.now() - startedAt) / 1000)}s.`,
    );
  } catch (error) {
    job.status = "failed";
    job.message = "Không xử lý được file PDF.";
    if (error instanceof ApiError || error instanceof AiError) {
      job.error = { code: error.code, message: error.message };
    } else {
      console.error(`Import PDF "${input.fileName}" failed:`, error);
      job.error = { code: "INTERNAL_ERROR", message: "Đã xảy ra lỗi phía máy chủ." };
    }
  } finally {
    jobsInQueue--;
    await rm(input.filePath, { force: true }).catch(() => undefined);
    setTimeout(() => jobs.delete(job.id), JOB_TTL_MS).unref();
  }
}

export function buildNoteContent(fileName: string, pdf: PdfText, points: string[], partPoints: string[][]) {
  const lines = [
    `Ý chính rút ra từ file PDF "${fileName}" (${pdf.totalPages} trang):`,
    "",
    ...points.map((point) => `- ${point}`),
  ];
  if (partPoints.length > 1) {
    lines.push("", "Chi tiết theo từng phần:");
    partPoints.forEach((items, i) => {
      const part = pdf.parts[i];
      lines.push("", `Phần ${i + 1} (trang ${part.fromPage}–${part.toPage}):`, ...items.map((p) => `- ${p}`));
    });
  }
  const footer = pdf.sampled
    ? `\n\n(Tài liệu dài: AI đọc ${pdf.parts.length} đoạn rải đều trong ${pdf.totalPages} trang, không đọc hết từng trang.)`
    : "";
  return lines.join("\n").slice(0, NOTE_MAX_CHARS - footer.length) + footer;
}
