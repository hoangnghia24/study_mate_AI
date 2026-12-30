/**
 * Kiểm tra và làm sạch câu trắc nghiệm AI tạo, trước khi thứ tự lựa chọn bị xáo.
 * Model nhỏ hay đưa lựa chọn trùng nhau và hay gọi lựa chọn bằng chữ cái dù prompt đã dặn không.
 */

type Option = { key: string; text: string };
type Choice = { options: Option[]; correctKey?: string; explanation: string };

/** Hai lựa chọn chỉ khác hoa thường, khoảng trắng hoặc dấu câu cuối là trùng nhau. Giữ ký hiệu khác vì "x^2" khác "x_2". */
const sameKey = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim().replace(/[\s.,;:]+$/, "");

/** Có hai lựa chọn giống nhau: người học chọn đúng chữ vẫn có thể bị chấm sai. */
export const hasSameOptions = (texts: string[]) => new Set(texts.map(sameKey)).size < texts.length;

const END = "(?![\\p{L}\\p{N}*+#]|-\\p{L})";
const LETTERS = `[A-D]${END}(?:(?:\\s*,\\s*|\\s*,?\\s+(?:và|hoặc|hay|and|or)\\s+)[A-D]${END})*`;
/** Tiếng Anh: "A" còn là mạo từ ("Answer: A router ..."), nên sau chữ cái phải là dấu câu, hết câu hoặc từ nối. */
const EN_AFTER = `(?=\\s*(?:[.,;:)\\]"”]|$)|\\s+(?:because|since|as|is|are|was|correct|incorrect|wrong)(?!\\p{L}))`;
const OPEN = `(["“(\\[]?)`;
const CLOSE = `(["”)\\]]?)`;
const START = "(?<![\\p{L}\\p{N}])";

const VI_NAMED = new RegExp(
  `${START}([Đđ]áp án|[Pp]hương án|[Ll]ựa chọn)((?:\\s+(?:đúng|sai|chính xác|còn lại))?(?:\\s*:|\\s+là)?\\s+)${OPEN}(${LETTERS})${CLOSE}`,
  "gu",
);
const EN_NAMED = new RegExp(`${START}([Oo]ptions?|[Aa]nswers?|[Cc]hoices?)((?:\\s*:|\\s+(?:is|are))?\\s+)${OPEN}(${LETTERS})${CLOSE}${EN_AFTER}`, "gu");
/** Chữ cái đứng đầu câu: "B đúng vì ...", "C is wrong because ...". */
const LEADING = new RegExp(
  `(^|[.!?;]\\s+)()()(${LETTERS})()(?=\\s+(?:là\\s+(?:đáp án|phương án|lựa chọn)|(?:đều\\s+)?(?:đúng|sai)|(?:is|are)\\s+(?:the\\s+)?(?:correct|incorrect|wrong|right))(?!\\p{L}))`,
  "gu",
);
/** Các cách nói "đáp án đúng là B". */
const CLAIMS = [
  new RegExp(`${START}(?:[Đđ]áp án|[Pp]hương án|[Ll]ựa chọn)\\s+(?:đúng|chính xác)(?:\\s*:|\\s+là)?\\s+["“(\\[]?([A-D])${END}`, "u"),
  new RegExp(`${START}(?:[Cc]orrect|[Rr]ight)\\s+(?:answer|option|choice)(?:\\s*:|\\s+is)?\\s+["“(\\[]?([A-D])${END}["”)\\]]?${EN_AFTER}`, "u"),
  new RegExp(`(?:^|[.!?;]\\s+)([A-D])\\s+(?:là\\s+(?:đáp án|phương án|lựa chọn)\\s+(?:đúng|chính xác)|đúng|is\\s+(?:the\\s+)?(?:correct|right))(?!\\p{L})`, "u"),
];

/** Lựa chọn kiểu "Cả A và B", "Both A and C" sai nghĩa sau khi xáo. */
const POINTS_TO_LETTER = new RegExp(`^(?:[Cc]ả|[Cc]hỉ|[Bb]oth|[Oo]nly)\\s+(?:(?:hai|ba)\\s+)?(?:(?:đáp án|phương án|options?)\\s+)?${LETTERS}|^[A-D]${END}\\s+(?:và|and)\\s+[A-D]${END}`, "u");

/** Thay "đáp án B" bằng nội dung của lựa chọn B, để lời giải thích đúng với mọi thứ tự hiển thị. */
export function nameOptions(text: string, options: Option[]): string {
  const name = (letter: string) => `“${options.find((o) => o.key === letter)!.text.trim().replace(/[.;,]+$/, "")}”`;
  const swap = (_all: string, word: string, link: string, open: string, letters: string, close: string) => {
    const names = letters.replace(/[A-D](?!\p{L})/gu, name);
    // Tên lựa chọn đã có ngoặc kép; chỉ bỏ dấu ngoặc cũ khi nó bao quanh chữ cái.
    return word + link + (open && close ? names : open + names + close);
  };
  return text.replace(VI_NAMED, swap).replace(EN_NAMED, swap).replace(LEADING, swap);
}

/** Bỏ nhãn AI chép kèm vào lựa chọn ("A. TCP"), vì sau khi xáo nhãn này sẽ sai chữ cái. */
function dropLabels(options: Option[]): Option[] {
  const label = (o: Option) => new RegExp(`^\\s*\\(?${o.key}[.):]\\s*(?=\\S)`);
  return options.every((o) => label(o).test(o.text)) ? options.map((o) => ({ ...o, text: o.text.replace(label(o), "") })) : options;
}

/**
 * Trả câu đã sạch, hoặc null nếu phải bỏ câu này:
 * lựa chọn trùng nhau, lựa chọn nhắc chữ cái khác ("Cả A và B"), hoặc lời giải thích nói đáp án khác với correctKey.
 */
export function cleanChoice<T extends Choice>(q: T): T | null {
  const options = dropLabels(q.options);
  if (hasSameOptions(options.map((o) => o.text))) return null;
  // Lựa chọn vốn là chữ cái (nhóm máu A, B...) thì chữ cái trong câu là nội dung, không phải nhãn.
  if (options.some((o) => /^[A-D]$/i.test(sameKey(o.text)))) return { ...q, options };
  if (options.some((o) => POINTS_TO_LETTER.test(o.text.trim()))) return null;
  const claimed = CLAIMS.map((pattern) => q.explanation.match(pattern)?.[1]).find(Boolean);
  if (claimed && claimed !== q.correctKey) return null;
  return { ...q, options, explanation: nameOptions(q.explanation, options) };
}
