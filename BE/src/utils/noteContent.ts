import { convert } from "html-to-text";
import sanitizeHtml from "sanitize-html";

/**
 * Nội dung ghi chú: ghi chú mới lưu dạng HTML (trình soạn thảo có cỡ chữ, màu chữ, bảng, hình ảnh...).
 * Ghi chú cũ là chữ thường, vẫn giữ nguyên. AI và giới hạn 20.000 ký tự tính trên phần chữ.
 */
export const NOTE_TEXT_MAX = 20000;
/** HTML dài hơn chữ nhiều (thẻ, style), nên giới hạn riêng. */
export const NOTE_HTML_MAX = 300000;

export const isHtml = (content: string) => /<(p|h[1-6]|ul|ol|table|div|img|blockquote|pre)[\s>]/i.test(content);

const STYLE_COLOR = [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i, /^[a-z]+$/i];

/** Chỉ giữ các thẻ/thuộc tính trình soạn thảo tạo ra, bỏ script, sự kiện onclick... (ghi chú có thể được chia sẻ). */
export function cleanNoteHtml(html: string) {
  return sanitizeHtml(html, {
    allowedTags: [
      "p", "br", "h1", "h2", "h3", "h4", "strong", "b", "em", "i", "u", "s", "mark", "span", "a",
      "ul", "ol", "li", "blockquote", "pre", "code", "hr", "img",
      "table", "colgroup", "col", "thead", "tbody", "tr", "th", "td",
    ],
    allowedAttributes: {
      "*": ["style"],
      a: ["href", "target", "rel"],
      img: ["src", "alt", "title", "width", "height"],
      th: ["colspan", "rowspan", "colwidth"],
      td: ["colspan", "rowspan", "colwidth"],
      col: ["span"],
      mark: ["data-color"],
      ol: ["start"],
      // Công thức toán: <span data-math="inline">$...$</span> và <p data-math="block">$$...$$</p>.
      span: [{ name: "data-math", values: ["inline"] }],
      p: [{ name: "data-math", values: ["block"] }],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["http", "https"] },
    allowedStyles: {
      "*": {
        color: STYLE_COLOR,
        "background-color": STYLE_COLOR,
        "font-size": [/^\d{1,2}(\.\d+)?(px|pt|em|rem)$/],
        "font-family": [/^[\w\s,"'-]{1,100}$/],
        "text-align": [/^(left|right|center|justify)$/],
        width: [/^\d+(px|%)$/],
        "min-width": [/^\d+px$/],
      },
    },
  });
}

/** Phần chữ của ghi chú để gửi AI. Bảng thành các ô cách nhau bằng " | ". */
export function noteText(content: string) {
  if (!isHtml(content)) return content;
  return convert(content, {
    wordwrap: false,
    selectors: [
      { selector: "img", format: "skip" },
      { selector: "a", options: { ignoreHref: true } },
      { selector: "h1", options: { uppercase: false } },
      { selector: "h2", options: { uppercase: false } },
      { selector: "h3", options: { uppercase: false } },
      { selector: "h4", options: { uppercase: false } },
      { selector: "table", format: "dataTable", options: { uppercaseHeaderCells: false } },
    ],
  }).trim();
}

/**
 * Chữ người dùng nhìn thấy, dùng để đếm giới hạn 20.000 ký tự và để tìm kiếm.
 * PHẢI giống hệt `htmlText` ở FE/src/lib/noteHtml.ts, nếu không bộ đếm trên web và backend sẽ lệch nhau.
 */
export function visibleText(content: string) {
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

/** Chữ thuần trên một dòng để tìm kiếm (không dính tên thẻ HTML, "&amp;"...). */
export const searchText = (content: string) => visibleText(content).normalize("NFC").replace(/\s+/g, " ").trim();

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Một ý AI dạng "Khái niệm: giải thích" → in đậm phần khái niệm cho dễ đọc. */
export function pointHtml(point: string) {
  const match = /^([^:]{2,60}):\s+(.+)$/s.exec(point.trim());
  if (match) return `<li><p><strong>${escapeHtml(match[1])}:</strong> ${escapeHtml(match[2])}</p></li>`;
  return `<li><p>${escapeHtml(point.trim())}</p></li>`;
}

export { escapeHtml };
