/** Tải một trang web và lấy phần chữ của bài viết. */
import { ApiError } from "../utils/http.js";
import { extractArticleInWorker } from "./article.js";
import { safeFetch } from "./safeFetch.js";

export type WebPage = { title: string; text: string; url: string };

/** Bộ mã chữ ghi trong header hoặc trong thẻ <meta>; mặc định UTF-8. */
export function decodeHtml(body: Buffer, contentType: string) {
  const name =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(body.subarray(0, 4096).toString("latin1"))?.[1] ??
    "utf-8";
  try {
    return new TextDecoder(name).decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

export async function readWebPage(start: URL): Promise<WebPage> {
  const { status, headers, body, url } = await safeFetch(start);
  if (status === 401 || status === 403) {
    throw new ApiError(422, "URL_FORBIDDEN", `Trang ${url.hostname} không cho đọc tự động hoặc cần đăng nhập. Hãy sao chép nội dung vào ghi chú, hoặc in trang ra PDF rồi tải lên.`);
  }
  if (status === 404 || status === 410) throw new ApiError(422, "URL_UNREACHABLE", "Trang web này không tồn tại (lỗi 404).");
  if (status < 200 || status >= 300) throw new ApiError(422, "URL_UNREACHABLE", `Trang ${url.hostname} báo lỗi ${status}. Hãy thử lại sau.`);

  const type = headers["content-type"] ?? "text/html";
  const isPlain = /^text\/(plain|markdown)/i.test(type);
  if (!isPlain && !/^(text\/html|application\/xhtml\+xml)/i.test(type)) {
    throw new ApiError(422, "URL_NOT_A_PAGE", "Link này là file, không phải trang web. Hãy tải file về máy rồi nhập ở mục “Tải file”.");
  }
  const source = decodeHtml(body, type);
  const article = isPlain ? { title: "", text: source.trim() } : await extractArticleInWorker(source);
  if (!article) throw new ApiError(422, "WEB_TOO_COMPLEX", "Trang web này quá phức tạp nên không đọc được. Hãy sao chép nội dung vào ghi chú, hoặc in trang ra PDF rồi tải lên.");
  const { title, text } = article;
  return { title: (title || url.hostname + url.pathname).replace(/\s+/g, " ").slice(0, 200), text, url: url.href };
}
