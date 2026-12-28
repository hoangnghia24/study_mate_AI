// Tìm câu trích (do backend dò thấy, xem BE/src/ai/quote.ts) trong ghi chú đang hiển thị và tô nổi bật.

const WORD_CHAR = /[\p{L}\p{N}]\p{M}*/gu;

type Char = { node: Text; start: number; end: number; /** Đứng đầu một từ. */ first: boolean };

/** Các chữ và số trong phần tử, bỏ qua dấu câu, khoảng trắng và ranh giới thẻ (in đậm, ô bảng...). */
function readChars(root: Element) {
  const chars: Char[] = [];
  let flat = "";
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    let last = -1;
    for (const match of node.data.matchAll(WORD_CHAR)) {
      const piece = match[0].normalize("NFC").toLowerCase();
      const end = match.index + match[0].length;
      flat += piece;
      for (let i = 0; i < piece.length; i++) chars.push({ node, start: match.index, end, first: i === 0 && match.index !== last });
      last = end;
    }
  }
  return { chars, flat };
}

function markLine(root: Element, line: string) {
  const target = (line.match(WORD_CHAR) ?? []).join("").normalize("NFC").toLowerCase();
  if (!target) return false;
  const { chars, flat } = readChars(root);
  let at = flat.indexOf(target);
  // Phải trọn từ: "cổng 44" không được khớp với "cổng 443".
  while (at >= 0 && !(chars[at].first && (chars[at + target.length]?.first ?? true))) at = flat.indexOf(target, at + 1);
  if (at < 0) return false;

  const ranges = new Map<Text, { start: number; end: number }>();
  for (const { node, start, end } of chars.slice(at, at + target.length)) {
    const range = ranges.get(node);
    if (range) range.end = end;
    else ranges.set(node, { start, end });
  }
  for (const [node, { start, end }] of ranges) {
    // Công thức toán sẽ được KaTeX vẽ lại toàn bộ nên tô cả công thức.
    const math = node.parentElement?.closest("[data-math]");
    if (math) {
      math.classList.add("quote-hit");
      continue;
    }
    const part = node.splitText(start);
    part.splitText(end - start);
    const mark = root.ownerDocument.createElement("mark");
    mark.className = "quote-hit";
    part.replaceWith(mark);
    mark.appendChild(part);
  }
  return true;
}

/** Đánh dấu câu trích bằng class "quote-hit". Trả về false nếu ghi chú không còn câu đó. */
export function markQuote(root: Element, quote: string) {
  return quote.split("\n").map((line) => markLine(root, line)).some(Boolean);
}
