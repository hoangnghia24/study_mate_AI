// Vẽ công thức toán bằng KaTeX, dùng chung cho trình soạn thảo, trang xem, quiz, thẻ và xuất file.
import katex from "katex";
import { ACCENTED, MathSegment, mathSource, splitMath, stripMath } from "./mathText";
import { escapeHtml } from "./noteHtml";

/**
 * KaTeX tách "ấ" thành chữ "a" và hai dấu chồng rời nên chữ tiếng Việt trong \text{...} bị lệch dấu.
 * Tạm đổi mỗi chữ có dấu thành một chữ Hán hiếm (KaTeX giữ nguyên), vẽ xong đổi lại.
 */
const LETTERS = Array.from(ACCENTED + ACCENTED.toUpperCase());
const STAND_IN = 0x9f00;
const hideAccents = (text: string) =>
  text.normalize("NFC").replace(/[À-ỹ]/g, (c) => {
    const i = LETTERS.indexOf(c);
    return i < 0 ? c : String.fromCharCode(STAND_IN + i);
  });
const showAccents = (text: string) =>
  text.replace(/[\u9f00-\u9f85]/g, (c) => LETTERS[c.charCodeAt(0) - STAND_IN] ?? c);

/** LaTeX → HTML (hoặc MathML để xuất Word). Viết sai cú pháp thì ném lỗi. */
export function mathHtml(latex: string, display: boolean, output: "htmlAndMathml" | "mathml" = "htmlAndMathml") {
  return showAccents(
    // trust mặc định là false: ghi chú được chia sẻ không chèn được link hay ảnh qua công thức.
    katex.renderToString(hideAccents(latex), { displayMode: display, output, strict: false, maxSize: 20, maxExpand: 500 }),
  );
}

/** Hình xem trước khi đang soạn: ô trống `{}` hiện thành ô vuông. Chỗ không đặt được ô vuông (như \text{}) thì để trống. */
export function mathPreview(latex: string, display: boolean) {
  try {
    return mathHtml(latex.replace(/\{\}/g, "{\\square}"), display);
  } catch {
    return mathHtml(latex, display);
  }
}

/** Lỗi cú pháp bằng tiếng Việt, null nếu công thức đúng. */
export function mathError(latex: string) {
  try {
    mathHtml(latex, true);
    return null;
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    const command = /Undefined control sequence: (\\\S+)/.exec(message);
    if (command) return `Không có lệnh ${command[1]}.`;
    if (/Expected '}'|Unexpected end of input|got 'EOF'/.test(message)) return "Công thức chưa viết xong, có thể thiếu dấu } hoặc phần đóng.";
    return "Công thức viết chưa đúng, hãy kiểm tra dấu ngoặc và tên lệnh.";
  }
}

const isValid = (math: MathSegment) => mathError(math.latex) === null;

/** Tách chữ do người dùng hoặc AI viết, chỉ nhận các công thức vẽ được. */
export const splitValidMath = (text: string) => (/[$\\]/.test(text) ? splitMath(text, isValid) : text ? [text] : []);

/** Vẽ một công thức vào phần tử. Công thức sai thì hiện nguyên chữ LaTeX màu đỏ. */
export function drawMath(el: HTMLElement, latex: string, display: boolean) {
  el.dataset.latex = latex; // để sao chép công thức đã vẽ rồi dán lại được
  try {
    el.innerHTML = mathHtml(latex, display);
    el.classList.remove("math-invalid");
  } catch {
    el.textContent = mathSource(latex, display);
    el.classList.add("math-invalid");
  }
}

/** LaTeX của một phần tử công thức, dù đã vẽ hay chưa. */
export const latexOf = (el: HTMLElement) => el.dataset.latex ?? stripMath(el.textContent ?? "");

/** Đổi $...$ gõ dạng chữ (AI viết, ghi chú cũ, nội dung dán vào) thành phần tử công thức như trình soạn thảo tạo ra. */
export function markMath(root: Element) {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const texts: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (/[$\\]/.test(node.data) && !node.parentElement?.closest("code, pre, [data-math]")) texts.push(node);
  }
  for (const node of texts) {
    const parts = splitValidMath(node.data);
    if (parts.every((part) => typeof part === "string")) continue;
    const parent = node.parentElement!;
    const only = parts.length === 1 ? (parts[0] as MathSegment) : null;
    // Cả đoạn văn chỉ có $$...$$ thì là công thức dòng riêng.
    if (only?.display && parent.tagName === "P" && parent.childNodes.length === 1) {
      parent.setAttribute("data-math", "block");
      parent.textContent = mathSource(only.latex, true);
      continue;
    }
    node.replaceWith(
      ...parts.map((part) => {
        if (typeof part === "string") return part;
        const span = doc.createElement("span");
        span.setAttribute("data-math", "inline");
        span.textContent = mathSource(part.latex, false);
        return span;
      }),
    );
  }
}

/** Phần tử công thức do trình soạn thảo hoặc markMath tạo ra. */
export const MATH_SELECTOR = '[data-math="inline"], [data-math="block"]';

/** Vẽ mọi phần tử công thức bên trong. */
export function drawMathIn(root: Element) {
  root.querySelectorAll<HTMLElement>(MATH_SELECTOR).forEach((el) => drawMath(el, latexOf(el), el.dataset.math === "block"));
}

/** markMath cho một chuỗi HTML. */
export function markMathHtml(html: string) {
  if (typeof window === "undefined" || !/[$\\]/.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  markMath(doc.body);
  return doc.body.innerHTML;
}

/** Chữ thường dán vào trình soạn thảo (từ ChatGPT, file .tex...) → HTML, null nếu không có công thức. */
export function pastedMathHtml(text: string) {
  const parts = splitValidMath(text.replace(/\r\n/g, "\n").trim());
  if (parts.every((part) => typeof part === "string")) return null;
  const blocks: string[] = [];
  let line = "";
  const flush = () => {
    if (line.trim()) blocks.push(`<p>${line}</p>`);
    line = "";
  };
  for (const part of parts) {
    if (typeof part !== "string") {
      const source = escapeHtml(mathSource(part.latex, part.display));
      if (part.display) {
        flush();
        blocks.push(`<p data-math="block">${source}</p>`);
      } else line += `<span data-math="inline">${source}</span>`;
      continue;
    }
    part.split("\n").forEach((text, i) => {
      if (i) flush();
      line += escapeHtml(text);
    });
  }
  // Chỉ một dòng thì chèn ngay tại con trỏ, không tách thành đoạn mới.
  if (!blocks.length) return line;
  flush();
  return blocks.join("");
}
