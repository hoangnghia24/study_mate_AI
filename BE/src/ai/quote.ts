/**
 * Kiểm tra câu trích: AI phải chép lại câu trong ghi chú mà nó dựa vào, và code tự dò câu đó trong ghi chú.
 * Kết quả luôn là chữ thật cắt từ ghi chú, không bao giờ là chữ của AI. Không thấy thì trả null.
 */

/** Câu trích dài hơn thì cắt bớt: người học chỉ cần thấy câu chứa đáp án. */
const QUOTE_MAX = 400;
/** Ngắn hơn thì trùng ngẫu nhiên quá dễ, không chứng minh được gì. */
const MIN_WORDS = 3;
const MIN_CHARS = 8;
/** AI chép lệch vài chữ (sai dấu, thiếu từ nối) thì vẫn nhận, miễn là giống câu trong ghi chú từ mức này. */
const MIN_SIMILARITY = 0.8;

/** Chỉ giữ chữ và số viết thường: bỏ qua khác biệt về dấu câu, khoảng trắng, dấu đầu dòng, vạch bảng. */
const squash = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

const words = (text: string) => text.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** Chữ số và từ phủ định: lệch một từ là đổi nghĩa cả câu, nên phải giống hệt. */
const criticalWords = (list: string[]) =>
  list.filter((w) => /\p{N}/u.test(w) || ["không", "chưa", "chẳng", "not", "no", "never"].includes(w)).join(" ");

/** Tỷ lệ từ giống nhau theo đúng thứ tự (0–1). */
function similarity(a: string[], b: string[]) {
  let row = new Array<number>(b.length + 1).fill(0);
  for (const word of a) {
    const next = [0];
    for (let j = 1; j <= b.length; j++) next[j] = word === b[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]);
    row = next;
  }
  return (2 * row[b.length]) / (a.length + b.length);
}

/** Gọn lại để lưu: bỏ dấu đầu dòng, khoảng trắng thừa; giữ xuống dòng để trang ghi chú tìm lại được từng dòng. */
function tidy(text: string) {
  const lines = text
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const quote = lines.join("\n");
  if (quote.length <= QUOTE_MAX) return quote;
  const space = quote.lastIndexOf(" ", QUOTE_MAX);
  return quote.slice(0, space > 0 ? space : QUOTE_MAX);
}

/** Tìm nguyên văn, trả về đoạn tương ứng trong ghi chú (kèm dấu câu ở cuối). */
function findExact(content: string, target: string) {
  let flat = "";
  // starts[i], ends[i]: vị trí trong ghi chú của ký tự thứ i trong `flat`.
  const starts: number[] = [];
  const ends: number[] = [];
  for (const match of content.matchAll(/[\p{L}\p{N}]\p{M}*/gu)) {
    const piece = squash(match[0]);
    flat += piece;
    for (let i = 0; i < piece.length; i++) {
      starts.push(match.index);
      ends.push(match.index + match[0].length);
    }
  }
  const isWordChar = (char: string | undefined) => !!char && /[\p{L}\p{M}\p{N}]/u.test(char);
  for (let at = flat.indexOf(target); at >= 0; at = flat.indexOf(target, at + 1)) {
    const start = starts[at];
    const end = ends[at + target.length - 1];
    // Phải trọn từ: "cổng 44" không được khớp với "cổng 443".
    if (isWordChar(content[start - 1]) || isWordChar(content[end])) continue;
    // Công thức toán nằm ở đầu hoặc cuối câu trích: lấy cả dấu $ để trang web vẽ được.
    const open = /\$+[^\p{L}\p{N}\s$]*$/u.exec(content.slice(Math.max(0, start - 20), start))?.[0] ?? "";
    let text = open + content.slice(start, end);
    const rest = content.slice(end);
    const close = text.split("$").length % 2 ? "" : (/^[^\p{L}\p{N}$]*\$+/u.exec(rest)?.[0] ?? "");
    text += close;
    return text + (/^[.!?…)"”]+/.exec(rest.slice(close.length))?.[0] ?? "");
  }
  return null;
}

/** Tìm câu trong ghi chú gần giống nhất với câu AI chép lại. */
function findSimilar(content: string, quote: string) {
  const target = words(quote);
  if (target.length < 5) return null;
  let best: { score: number; sentence: string } | null = null;
  for (const sentence of content.split(/\n+|(?<=[.!?…;])\s+/)) {
    const candidate = words(sentence);
    if (criticalWords(candidate) !== criticalWords(target)) continue;
    const score = similarity(target, candidate);
    if (score >= MIN_SIMILARITY && score > (best?.score ?? 0)) best = { score, sentence };
  }
  return best?.sentence ?? null;
}

/**
 * Dò câu AI trích (`quote`) trong nội dung ghi chú (`content`, phần chữ).
 * Trả về đoạn thật trong ghi chú, hoặc null nếu ghi chú không có câu đó.
 */
export function locateQuote(content: string, quote: unknown): string | null {
  if (typeof quote !== "string") return null;
  const target = squash(tidy(quote));
  if (target.length < MIN_CHARS || words(quote).length < MIN_WORDS) return null;
  const found = findExact(content, target) ?? findSimilar(content, quote);
  return found && tidy(found);
}
