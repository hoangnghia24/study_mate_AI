// Nội dung ghi chú: ghi chú mới là HTML từ trình soạn thảo, ghi chú cũ là chữ thường.

export const NOTE_TEXT_MAX = 20000;

export const isHtml = (content: string) => /<(p|h[1-6]|ul|ol|table|div|img|blockquote|pre)[\s>]/i.test(content);

export const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Chữ thường → HTML có bố cục: dòng "- ..." thành danh sách, dòng kết thúc bằng ":" (như "Phần 1 (trang 1–5):"
 * trong ghi chú AI tạo từ PDF trước đây) thành tiêu đề để thu gọn được.
 */
export function plainToHtml(text: string) {
  const out: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) out.push(`<ul>${list.map((item) => `<li><p>${item}</p></li>`).join("")}</ul>`);
    list = [];
  };
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    if (bullet) {
      list.push(escapeHtml(bullet[1]));
      continue;
    }
    flush();
    if (!line) continue;
    if (line.endsWith(":") && line.length <= 120) out.push(`<h3>${escapeHtml(line.slice(0, -1))}</h3>`);
    else out.push(`<p>${escapeHtml(raw)}</p>`);
  }
  flush();
  return out.join("");
}

export const toHtml = (content: string) => (isHtml(content) ? content : plainToHtml(content));

/**
 * Chữ thuần của HTML (đếm ký tự, xem trước trong danh sách).
 * PHẢI giống hệt `visibleText` ở BE/src/utils/noteContent.ts, nếu không bộ đếm trên web và backend sẽ lệch nhau.
 */
export function htmlText(content: string) {
  if (!isHtml(content)) return content;
  return content
    .replace(/<\/(p|h[1-6]|li|tr|blockquote)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
