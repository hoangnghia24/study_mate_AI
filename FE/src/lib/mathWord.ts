// Đổi MathML (do KaTeX tạo) thành OMML, định dạng công thức của Word, để công thức sửa được trong Word.
import { mathHtml } from "./math";
import { escapeHtml } from "./noteHtml";

const val = (name: string, value: string) => `<m:${name} m:val="${escapeHtml(value)}"/>`;
const arg = (name: string, body: string) => `<m:${name}>${body}</m:${name}>`;

/** Kiểu chữ của MathML → thuộc tính của Word. */
const VARIANTS: Record<string, string> = {
  normal: val("sty", "p"),
  bold: val("sty", "b"),
  italic: val("sty", "i"),
  "bold-italic": val("sty", "bi"),
  script: val("scr", "script") + val("sty", "p"),
  fraktur: val("scr", "fraktur") + val("sty", "p"),
  "sans-serif": val("scr", "sans-serif") + val("sty", "p"),
  monospace: val("scr", "monospace") + val("sty", "p"),
};

const FONT = '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr>';
const run = (text: string, props = "") =>
  text ? `<m:r>${props && `<m:rPr>${props}</m:rPr>`}${FONT}<m:t xml:space="preserve">${escapeHtml(text)}</m:t></m:r>` : "";

/** Dấu mũ, dấu ngã, vectơ... của KaTeX → ký tự dấu của Word. */
const ACCENTS: Record<string, string> = {
  "^": "\u0302", "ˆ": "\u0302", "~": "\u0303", "˜": "\u0303", "˙": "\u0307", "¨": "\u0308", "ˊ": "\u0301", "ˋ": "\u0300",
  "ˇ": "\u030c", "˘": "\u0306", "\u20d7": "\u20d7", "→": "\u20d7", "←": "\u20d6", "↔": "\u20e1",
};
const BARS = /^[‾¯ˉ_\u0332]$/;
const NARY = /^[∑∏∐∫∬∭∮⋃⋂⨁⨂⋁⋀]$/;
const RELATION = /^[=<>≤≥≠≈≡∼≃≅⇒⇔→⟹⟺∈∉⊂⊆,;]$/;

const text = (el: Element | undefined) => el?.textContent?.trim() ?? "";
const APPLY = "\u2061"; // KaTeX đặt ký tự này sau tên hàm: sin, lim, max...

/** ℝ, ℕ... là ký tự có sẵn, chắc chắn hiện đúng hơn là chữ R kèm kiểu "double-struck". */
const DOUBLE_STRUCK: Record<string, string> = { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" };
const doubleStruck = (letters: string) =>
  letters.replace(/[A-Z]/g, (c) => DOUBLE_STRUCK[c] ?? String.fromCodePoint(0x1d538 + c.charCodeAt(0) - 65));

/** Dấu ngoặc: "∣" (chia hết) và "∥" của KaTeX thành gạch đứng thường để Word co giãn được. */
const fence = (el: Element) => text(el).replace("∣", "|").replace("∥", "‖");
/** KaTeX hay bọc một phần tử trong nhiều lớp mrow/mstyle; bỏ các lớp chỉ có một con. */
function unwrap(el: Element): Element {
  return /^(mrow|mstyle|mpadded)$/.test(el.localName) && el.children.length === 1 ? unwrap(el.children[0]) : el;
}
const isNary = (el: Element) => /^(munderover|munder|mover|msubsup|msub|msup)$/.test(el.localName) && NARY.test(text(unwrap(el.children[0])));
const isFence = (el: Element | undefined) => el?.localName === "mo" && el.getAttribute("fence") === "true";

function delimiters(open: string, close: string, body: string) {
  return arg("d", arg("dPr", val("begChr", open) + val("endChr", close) + val("grow", "1")) + arg("e", body));
}

const isApply = (el: Element | undefined) => el?.localName === "mo" && text(el) === APPLY;
const isLimit = (el: Element) => /^(munder|msub|msup|msubsup)$/.test(el.localName) && text(el.children[0]).endsWith(APPLY);

/** Phần đi với tên hàm: tới phép cộng, trừ, dấu so sánh hoặc hàm kế tiếp, không cắt giữa cặp ngoặc. */
function argumentEnd(items: Element[], start: number) {
  let depth = 0;
  for (let i = start; i < items.length; i++) {
    const el = items[i];
    if (isLimit(el) || isApply(items[i + 1])) return i;
    if (el.localName !== "mo") continue;
    const sign = text(el);
    if (/^[([{]$/.test(sign)) depth++;
    else if (/^[)\]}]$/.test(sign)) {
      if (--depth < 0) return i;
    } else if (!depth && (/^[+−±]$/.test(sign) || RELATION.test(sign))) return i;
  }
  return items.length;
}

/** Một dãy phần tử cạnh nhau. Ký hiệu ∑, ∫ của Word phải chứa biểu thức đứng sau nó. */
function row(items: Element[]): string {
  if (items.length > 1 && isFence(items[0])) {
    const closed = isFence(items[items.length - 1]);
    return delimiters(fence(items[0]), closed ? fence(items[items.length - 1]) : "", row(items.slice(1, closed ? -1 : undefined)));
  }
  let out = "";
  for (let i = 0; i < items.length; i++) {
    const nary = isNary(items[i]) || (items[i].localName === "mo" && NARY.test(text(items[i])));
    if (isLimit(items[i]) || isApply(items[i + 1])) {
      const start = i + (isLimit(items[i]) ? 1 : 2);
      const end = argumentEnd(items, start);
      const body = row(items.slice(start, end));
      out += body ? arg("func", arg("fName", convert(items[i])) + arg("e", body)) : convert(items[i]);
      i = Math.max(start, end) - 1;
      continue;
    }
    if (!nary) {
      out += convert(items[i]);
      continue;
    }
    let end = i + 1;
    while (end < items.length && !(items[end].localName === "mo" && RELATION.test(text(items[end])))) end++;
    out += naryOf(items[i], row(items.slice(i + 1, end)));
    i = end - 1;
  }
  return out;
}

function naryOf(el: Element, body: string) {
  const [base, first, second] = el.localName === "mo" ? [el] : Array.from(el.children);
  const over = /^(mover|msup)$/.test(el.localName);
  const sub = over ? undefined : first;
  const sup = over ? first : second;
  return arg(
    "nary",
    arg("naryPr", val("chr", text(base)) + val("limLoc", el.localName.startsWith("mu") || el.localName === "mover" ? "undOvr" : "subSup") + (sub ? "" : val("subHide", "1")) + (sup ? "" : val("supHide", "1"))) +
      arg("sub", sub ? convert(sub) : "") +
      arg("sup", sup ? convert(sup) : "") +
      // Ô trống sẽ hiện khung nét đứt trong Word, nên đặt một khoảng trắng.
      arg("e", body || run("\u200b")),
  );
}

function limits(el: Element) {
  const [base, first, second] = Array.from(el.children);
  const under = el.localName === "mover" ? undefined : first;
  const over = el.localName === "mover" ? first : second;
  const mark = text(over ?? under);
  if (el.localName !== "munderover") {
    if (BARS.test(mark)) return arg("bar", arg("barPr", val("pos", over ? "top" : "bot")) + arg("e", convert(base)));
    if (over && el.getAttribute("accent") === "true" && ACCENTS[mark]) {
      return arg("acc", arg("accPr", val("chr", ACCENTS[mark])) + arg("e", convert(base)));
    }
    if (/^[⏞⏟]$/.test(mark)) {
      const pos = over ? "top" : "bot";
      return arg("groupChr", arg("groupChrPr", val("chr", mark) + val("pos", pos) + val("vertJc", over ? "bot" : "top")) + arg("e", convert(base)));
    }
  }
  let out = convert(base);
  if (under) out = arg("limLow", arg("e", out) + arg("lim", convert(under)));
  if (over) out = arg("limUpp", arg("e", out) + arg("lim", convert(over)));
  return out;
}

function convert(el: Element): string {
  const children = Array.from(el.children);
  const part = (i: number) => (children[i] ? convert(children[i]) : "");
  switch (el.localName) {
    case "mi":
    case "mn":
    case "mo": {
      const content = text(el).replaceAll(APPLY, "");
      const variant = el.getAttribute("mathvariant");
      if (variant === "double-struck") return run(doubleStruck(content), VARIANTS.normal);
      // Tên hàm như sin, lim viết chữ đứng; biến một chữ cái viết nghiêng (mặc định của Word).
      return run(content, VARIANTS[variant ?? ""] ?? (el.localName === "mi" && content.length > 1 ? VARIANTS.normal : ""));
    }
    case "mtext":
      return run(el.textContent ?? "", '<m:nor/>');
    case "mspace":
      return run(" ");
    case "mfrac": {
      const noBar = /^0/.test(el.getAttribute("linethickness") ?? "");
      return arg("f", (noBar ? arg("fPr", val("type", "noBar")) : "") + arg("num", part(0)) + arg("den", part(1)));
    }
    case "msqrt":
      return arg("rad", arg("radPr", val("degHide", "1")) + arg("deg", "") + arg("e", row(children)));
    case "mroot":
      return arg("rad", arg("deg", part(1)) + arg("e", part(0)));
    case "msup":
      return arg("sSup", arg("e", part(0)) + arg("sup", part(1)));
    case "msub":
      return arg("sSub", arg("e", part(0)) + arg("sub", part(1)));
    case "msubsup":
      return arg("sSubSup", arg("e", part(0)) + arg("sub", part(1)) + arg("sup", part(2)));
    case "munder":
    case "mover":
    case "munderover":
      return isNary(el) ? naryOf(el, "") : limits(el);
    case "mtable": {
      const align = (el.getAttribute("columnalign") ?? "").split(" ");
      const rows = children.map((tr) => Array.from(tr.children));
      const columns = Math.max(1, ...rows.map((cells) => cells.length));
      const props = Array.from({ length: columns }, (_, i) =>
        arg("mc", arg("mcPr", val("count", "1") + val("mcJc", /^(left|right)$/.test(align[i] ?? "") ? align[i] : "center"))),
      );
      const cells = rows.map((list) => arg("mr", Array.from({ length: columns }, (_, i) => arg("e", list[i] ? convert(list[i]) : "")).join("")));
      return arg("m", arg("mPr", val("plcHide", "1") + arg("mcs", props.join(""))) + cells.join(""));
    }
    case "menclose":
      return el.getAttribute("notation") === "box" ? arg("borderBox", arg("e", row(children))) : row(children);
    case "mphantom":
    case "annotation":
      return "";
    default:
      return row(children); // math, semantics, mrow, mstyle, mpadded, mtd...
  }
}

/** LaTeX → XML công thức của Word, null nếu LaTeX sai. */
export function wordMath(latex: string, display: boolean) {
  try {
    const doc = new DOMParser().parseFromString(mathHtml(latex, display, "mathml"), "text/html");
    const math = `<m:oMath>${convert(doc.querySelector("math")!)}</m:oMath>`;
    return display ? `<m:oMathPara>${math}</m:oMathPara>` : math;
  } catch {
    return null;
  }
}
