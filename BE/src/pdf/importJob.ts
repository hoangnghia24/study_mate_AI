/**
 * Nhập PDF nặng (tài liệu ~100 trang, giáo trình) chạy nền (job), để request không bị treo nhiều phút.
 *
 * - Đọc chữ của TẤT CẢ các trang theo lô nhỏ và nhường event loop giữa các lô → server vẫn trả lời request khác.
 * - Cắt chữ thành các phần ~12.000 ký tự theo thứ tự trang. Tối đa PDF_MAX_PARTS phần (mặc định 40 ≈ 480.000 ký tự,
 *   đủ cho PDF 100–200 trang); sách dài hơn thì AI đọc 40 phần rải đều.
 * - AI rút ý chính từng phần (map). Nhiều phần thì gộp vài phần liền nhau thành ý chính của từng chương,
 *   rồi gộp các chương thành ý chính chung (reduce 2 tầng), để mỗi lần gọi AI không quá dài.
 * - Mỗi lúc chỉ xử lý 1 file để không làm quá tải laptop chạy Ollama; tối đa 3 file chờ.
 */
import { randomUUID } from "node:crypto";
import { escapeHtml, NOTE_TEXT_MAX, noteText, pointHtml } from "../utils/noteContent.js";
import { readFile, rm } from "node:fs/promises";
import { PDFParse } from "pdf-parse";
import { AiError, extractKeyPoints, extractPartPoints, mergeKeyPoints, mergeSectionPoints } from "../ai/index.js";
import { config } from "../config.js";
import { Note } from "../models/Note.js";
import { ApiError } from "../utils/http.js";

/** Số ký tự mỗi phần gửi cho AI (vừa num_ctx 16384 của model local). */
export const PART_CHARS = 12000;
/** Quá số phần này thì gộp vài phần thành 1 chương trước khi tổng hợp. */
const MAX_SECTIONS = 8;
/** Số trang trích chữ mỗi lần, sau đó nhường event loop. */
const PAGES_PER_BATCH = 10;
/** Số job tối đa đang chạy + đang chờ. */
const MAX_JOBS_IN_QUEUE = 3;
/** Giữ trạng thái job trong bộ nhớ 60 phút để frontend hỏi lại. */
const JOB_TTL_MS = 60 * 60_000;
const NOTE_MAX_CHARS = NOTE_TEXT_MAX;

export type PdfPart = { fromPage: number; toPage: number; text: string };

export type PdfText = {
  totalPages: number;
  parts: PdfPart[];
  /** true nếu tài liệu quá dài, AI chỉ đọc các phần rải đều (không đọc hết). */
  sampled: boolean;
};

const nextTick = () => new Promise<void>((resolve) => setImmediate(resolve));

function cleanText(text: string) {
  return text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

/** Trích chữ toàn bộ PDF rồi cắt thành các phần ≤ PART_CHARS ký tự theo thứ tự trang. */
export async function readPdfParts(
  data: Uint8Array,
  maxParts: number,
  onProgress?: (donePages: number, totalPages: number) => void,
): Promise<PdfText> {
  const parser = new PDFParse({ data });
  try {
    let totalPages: number;
    try {
      totalPages = (await parser.getInfo()).total;
    } catch {
      throw new ApiError(422, "PDF_UNREADABLE", "Không đọc được file PDF (file hỏng hoặc có mật khẩu).");
    }

    const chunks: PdfPart[] = [];
    let current: PdfPart | null = null;
    const addPage = (page: number, text: string) => {
      // Trang quá dài (hiếm) thì cắt nhỏ.
      for (let i = 0; i < text.length; i += PART_CHARS) {
        const piece = text.slice(i, i + PART_CHARS);
        if (current && current.text.length + piece.length + 1 > PART_CHARS) {
          chunks.push(current);
          current = null;
        }
        if (current) {
          current.text += "\n" + piece;
          current.toPage = page;
        } else {
          current = { fromPage: page, toPage: page, text: piece };
        }
      }
    };

    for (let first = 1; first <= totalPages; first += PAGES_PER_BATCH) {
      const last = Math.min(totalPages, first + PAGES_PER_BATCH - 1);
      try {
        const result = await parser.getText({ first, last, pageJoiner: "" });
        result.pages.forEach((p, i) => {
          const text = cleanText(p.text);
          if (text) addPage(p.num ?? first + i, text);
        });
      } catch (error) {
        // Trang lỗi thì bỏ qua, vẫn đọc các trang còn lại.
        console.warn(`Skip unreadable PDF pages ${first}-${last}:`, error instanceof Error ? error.message : error);
      }
      onProgress?.(last, totalPages);
      await nextTick();
    }
    if (current) chunks.push(current);

    // Sách quá dài: chọn maxParts phần rải đều từ đầu tới cuối.
    if (chunks.length <= maxParts) return { totalPages, parts: chunks, sampled: false };
    const parts = Array.from({ length: maxParts }, (_, i) => chunks[Math.floor((i * chunks.length) / maxParts)]);
    return { totalPages, parts, sampled: true };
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
  /** Chế độ "extract": nội dung ý chính để frontend chèn thêm vào ghi chú đang sửa (không tạo ghi chú mới). */
  content: string | null;
  error: { code: string; message: string } | null;
  createdAt: string;
};

/** Không có subjectId = chế độ "extract": chỉ trả nội dung, không tạo ghi chú. */
type ImportInput = { ownerId: string; filePath: string; fileName: string; subjectId?: string; title?: string };

const jobs = new Map<string, ImportJob>();
/** jobId → id người tải file (người khác không xem được tiến độ). */
const jobOwners = new Map<string, string>();
let queue: Promise<void> = Promise.resolve();
let jobsInQueue = 0;

export function getImportJob(id: string, ownerId: string) {
  return jobOwners.get(id) === ownerId ? (jobs.get(id) ?? null) : null;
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
    content: null,
    error: null,
    createdAt: new Date().toISOString(),
  };
  jobs.set(job.id, job);
  jobOwners.set(job.id, input.ownerId);
  jobsInQueue++;
  queue = queue.then(() => runJob(job, input));
  return job;
}

function update(job: ImportJob, status: JobStatus, message: string, progress: number) {
  Object.assign(job, { status, message, progress: Math.round(progress) });
}

/** Chia danh sách thành các nhóm liền nhau, mỗi nhóm `size` phần tử. */
function groupsOf<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

/** Ý chính của một chương (nhóm phần liền nhau) để ghi vào phần "chi tiết" của ghi chú. */
export type Section = { fromPage: number; toPage: number; points: string[] };

async function runJob(job: ImportJob, input: ImportInput) {
  const startedAt = Date.now();
  try {
    update(job, "reading", "Đang đọc chữ trong file PDF...", 2);
    const data = new Uint8Array(await readFile(input.filePath));
    const pdf = await readPdfParts(data, config.pdfMaxParts, (done, total) =>
      update(job, "reading", `Đang đọc chữ trong file PDF (trang ${done}/${total})...`, 2 + (18 * done) / total),
    );
    const textChars = pdf.parts.reduce((sum, part) => sum + part.text.length, 0);
    if (textChars < 50) {
      throw new ApiError(422, "PDF_NO_TEXT", "PDF không có đủ chữ để phân tích (có thể là file ảnh scan).");
    }

    const { parts } = pdf;
    let result: { title: string; points: string[]; model: string };
    let sections: Section[] = [];
    if (parts.length === 1) {
      update(job, "analyzing", "AI đang đọc tài liệu...", 25);
      result = await extractKeyPoints(parts[0].text);
    } else {
      // Tổng số lần gọi AI, để tính phần trăm tiến độ.
      const groupSize = parts.length > MAX_SECTIONS ? Math.ceil(parts.length / MAX_SECTIONS) : 1;
      const partGroups = groupsOf(parts.map((_, i) => i), groupSize);
      const totalCalls = parts.length + (groupSize > 1 ? partGroups.length : 0) + 1;
      let calls = 0;
      const step = (message: string) => update(job, "analyzing", message, 20 + (70 * calls++) / totalCalls);

      const partPoints: string[][] = [];
      for (const [i, part] of parts.entries()) {
        step(`AI đang đọc phần ${i + 1}/${parts.length} (trang ${part.fromPage}–${part.toPage})...`);
        partPoints.push(await extractPartPoints(part.text, i + 1, parts.length));
      }
      for (const [g, indexes] of partGroups.entries()) {
        const fromPage = parts[indexes[0]].fromPage;
        const toPage = parts[indexes.at(-1)!].toPage;
        let points = partPoints[indexes[0]];
        if (indexes.length > 1) {
          step(`AI đang tổng hợp chương ${g + 1}/${partGroups.length} (trang ${fromPage}–${toPage})...`);
          points = await mergeSectionPoints(indexes.map((i) => partPoints[i]));
        }
        sections.push({ fromPage, toPage, points });
      }
      step("AI đang tổng hợp ý chính của cả tài liệu...");
      result = await mergeKeyPoints(sections.map((s) => s.points));
    }

    const content = buildNoteContent(input.fileName, pdf, result.points, sections);
    if (input.subjectId) {
      update(job, "analyzing", "Đang lưu ghi chú...", 95);
      const note = await Note.create({
        owner: input.ownerId,
        title: (input.title || result.title).slice(0, 150),
        content,
        subject: input.subjectId,
        fromPdf: true,
      });
      job.noteId = String(note._id);
    } else {
      job.content = content;
    }
    update(job, "done", "Hoàn tất!", 100);
    console.log(
      `Imported PDF "${input.fileName}" (${pdf.totalPages} pages, ${parts.length} parts, ${sections.length} sections) ` +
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
    setTimeout(() => {
      jobs.delete(job.id);
      jobOwners.delete(job.id);
    }, JOB_TTL_MS).unref();
  }
}

/**
 * Ghi chú HTML có bố cục rõ ràng: tiêu đề, danh sách ý chính, rồi từng phần có tiêu đề riêng
 * (trang xem ghi chú cho thu gọn/mở rộng từng mục). Phần chữ không vượt NOTE_MAX_CHARS.
 */
export function buildNoteContent(fileName: string, pdf: PdfText, points: string[], sections: Section[]) {
  const footer = pdf.sampled
    ? `<p><em>(Tài liệu rất dài: AI đọc ${pdf.parts.length} đoạn rải đều trong ${pdf.totalPages} trang, không đọc hết từng trang.)</em></p>`
    : "";
  const blocks = [
    `<h2>📄 Ý chính rút ra từ file PDF "${escapeHtml(fileName)}" (${pdf.totalPages} trang)</h2>`,
    `<ul>${points.map(pointHtml).join("")}</ul>`,
  ];
  if (sections.length > 1) {
    blocks.push("<h2>Chi tiết theo từng phần</h2>");
    sections.forEach((section, i) => {
      blocks.push(`<h3>Phần ${i + 1} (trang ${section.fromPage}–${section.toPage})</h3><ul>${section.points.map(pointHtml).join("")}</ul>`);
    });
  }
  // Bỏ bớt các phần cuối nếu chữ vượt giới hạn của ghi chú.
  const limit = NOTE_MAX_CHARS - noteText(footer).length - 10;
  while (blocks.length > 2 && noteText(blocks.join("")).length > limit) blocks.pop();
  let html = blocks.join("");
  if (noteText(html).length > limit) html = `<p>${escapeHtml(noteText(html).slice(0, limit))}</p>`;
  return html + footer;
}
