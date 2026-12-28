// Tìm công thức LaTeX trong chữ thường (chưa vẽ). Tách khỏi math.ts để test được mà không cần KaTeX.

export type MathSegment = { latex: string; display: boolean };

/** Cách lưu công thức trong ghi chú: $...$ cùng dòng, $$...$$ dòng riêng. */
export const mathSource = (latex: string, display: boolean) => (display ? `$$${latex}$$` : `$${latex}$`);

/** Bỏ dấu $ hai bên, ngược với mathSource. */
export const stripMath = (source: string) => source.trim().replace(/^(\$\$?)([\s\S]*)\1$/, "$2").trim();

// $...$ không được dính liền chữ hay số bên ngoài ("5$-10$", "$5-$7" là tiền), không có khoảng trắng sát dấu $.
const FORMULA =
  /(?<!\\)\$\$([^$]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\\w$])\$(?!\s)((?:\\[\s\S]|[^$\\\n])+?)(?<!\s)\$(?!\d)/g;

/** Các chữ cái tiếng Việt có dấu, chữ thường. */
export const ACCENTED = "àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ";
const VIETNAMESE = new RegExp(`[${ACCENTED}]`, "i");

/** Có chữ tiếng Việt ngoài \text{...} thì là câu văn có dấu $, không phải công thức. */
export const isProse = (latex: string) => VIETNAMESE.test(latex.normalize("NFC").replace(/\\(?:text\w*|mbox|operatorname)\s*\{[^{}]*\}/g, ""));

/** Tách chữ thành các đoạn thường và công thức. `accept` trả false thì giữ nguyên chữ. */
export function splitMath(text: string, accept: (math: MathSegment) => boolean = () => true): (string | MathSegment)[] {
  const out: (string | MathSegment)[] = [];
  let end = 0;
  for (const m of text.matchAll(FORMULA)) {
    const math = { latex: (m[1] ?? m[2] ?? m[3] ?? m[4]).trim(), display: m[1] !== undefined || m[2] !== undefined };
    if (!math.latex || (m[4] !== undefined && isProse(math.latex)) || !accept(math)) continue;
    if (m.index > end) out.push(text.slice(end, m.index));
    out.push(math);
    end = m.index + m[0].length;
  }
  if (end < text.length) out.push(text.slice(end));
  return out;
}
