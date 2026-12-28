/**
 * Lấy phần bài viết chính của một trang web (bỏ menu, quảng cáo, bình luận) bằng Readability, thư viện của Firefox.
 *
 * File này chạy trong một luồng riêng (worker): trang web do người lạ viết, HTML cố tình lồng hàng nghìn thẻ có thể làm
 * việc phân tích kéo dài rất lâu. Chạy riêng thì server vẫn trả lời request khác và dừng được khi quá giờ.
 */
import { Readability } from "@mozilla/readability";
import { convert } from "html-to-text";
import { parseHTML } from "linkedom";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

export type Article = { title: string; text: string };

const TIMEOUT_MS = 15_000;

/** HTML → chữ thuần; mỗi hàng của bảng thành một dòng. */
const toText = (html: string) =>
  convert(html, {
    wordwrap: false,
    selectors: [
      ...["img", "nav", "footer", "aside", "form", "button", "script", "style", "noscript", "title"].map((selector) => ({ selector, format: "skip" })),
      { selector: "a", options: { ignoreHref: true } },
      ...["h1", "h2", "h3", "h4", "h5", "h6"].map((selector) => ({ selector, options: { uppercase: false } })),
      { selector: "table", format: "dataTable", options: { uppercaseHeaderCells: false } },
    ],
  }).trim();

export function extractArticle(html: string): Article {
  const { document } = parseHTML(html);
  const pageTitle = document.title?.trim() ?? "";
  // Readability sửa trực tiếp trên document, nên lấy sẵn toàn bộ phần thân để dự phòng.
  const body = document.body?.innerHTML || html;
  // Trang tài liệu lập trình hay bọc tên hàm trong nút bấm (để rê chuột xem kiểu dữ liệu); Readability xóa mọi nút nên mất chữ.
  for (const button of document.querySelectorAll("pre button, code button")) button.replaceWith(button.textContent ?? "");
  const article = new Readability(document as unknown as ConstructorParameters<typeof Readability>[0]).parse();
  const text = article?.content ? toText(article.content) : "";
  // Trang ngắn hoặc bố cục lạ mà Readability không nhận ra bài viết thì lấy chữ của cả trang.
  return { title: article?.title?.trim() || pageTitle, text: text.length >= 200 ? text : toText(body) || text };
}

/** Chạy `extractArticle` trong luồng riêng; null nếu trang quá phức tạp (quá giờ, hết bộ nhớ). */
export function extractArticleInWorker(html: string, timeoutMs = TIMEOUT_MS): Promise<Article | null> {
  return new Promise((resolve) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { html }, resourceLimits: { maxOldGenerationSizeMb: 512 } });
    const finish = (article: Article | null) => {
      clearTimeout(timer);
      resolve(article);
      void worker.terminate();
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    worker.once("message", (article: Article) => finish(article));
    worker.once("error", (error) => {
      console.warn("Could not parse web page:", error.message);
      finish(null);
    });
  });
}

if (!isMainThread && typeof workerData?.html === "string") parentPort?.postMessage(extractArticle(workerData.html));
