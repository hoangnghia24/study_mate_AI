/**
 * Lọc các "cách viết khác" của đáp án điền từ do AI đưa ra.
 * Model nhỏ hay đưa một đáp án SAI vào đây (đáp án "bắt tay ba bước", cách viết khác "bắt tay 4 bước"),
 * làm người học gõ sai vẫn được chấm đúng. Nên chỉ nhận cách viết mà code có căn cứ để tin.
 */
import { normalizeAnswer } from "../quiz/textMatch.js";

const NUMBER_WORDS: Record<string, string> = {
  một: "1", hai: "2", ba: "3", bốn: "4", tư: "4", năm: "5", sáu: "6", bảy: "7", tám: "8", chín: "9", mười: "10",
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
};

const words = (text: string) => normalizeAnswer(text).split(/[\s\-/]+/).filter(Boolean);
/** "Bắt tay ba bước" và "bắt tay 3 bước" thành cùng một chuỗi. */
const withDigits = (text: string) => words(text).map((w) => NUMBER_WORDS[w] ?? w).join(" ");
const numbers = (text: string) => (withDigits(text).match(/\d+(?:\.\d+)?/g) ?? []).sort().join(" ");

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const hasAccents = (text: string) => plain(text) !== text.normalize("NFD");

/** "TCP" là chữ đầu của "Transmission Control Protocol"; "CSDL" là của "cơ sở dữ liệu". */
function isAcronym(short: string, long: string) {
  const letters = plain(short).toLowerCase().replace(/[^a-z0-9]/g, "");
  const parts = words(plain(long));
  return letters.length >= 2 && parts.length >= 2 && letters === parts.map((w) => w[0]).join("");
}

const escape = (text: string) => text.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Ghi chú tự giới thiệu hai tên là một: "A (B)", "A (tiếng Anh: B)", "A hay còn gọi là B", "A, viết tắt là B". */
function isIntroduced(a: string, b: string, note: string) {
  const link = "(?:\\s*\\((?:[^()]{0,20}[:\\s])?|\\s*,?\\s*(?:hay\\s+)?(?:còn\\s+)?(?:được\\s+)?(?:gọi là|viết tắt là|gọi tắt là)\\s+|,?\\s+(?:also known as|also called|abbreviated as|or simply)\\s+)";
  const edge = "(?![\\p{L}\\p{N}])";
  const pair = (x: string, y: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(x)}${link}${escape(y)}${edge}`, "iu").test(note);
  return pair(a, b) || pair(b, a);
}

/** `other` có phải cùng một đáp án với `answer` không. Không chắc thì trả false. */
export function isSameAnswer(answer: string, other: string, content: string) {
  if (!normalizeAnswer(other)) return false;
  const note = content.normalize("NFC");
  if (withDigits(answer) === withDigits(other)) return true;
  if (isIntroduced(answer.normalize("NFC"), other.normalize("NFC"), note)) return true;
  if (numbers(answer) !== numbers(other)) return false;
  // Ghi chú nhắc tới tên này như một khái niệm riêng (hỏi TCP, AI đưa thêm UDP).
  const mentioned = ` ${normalizeAnswer(note)} `.includes(` ${normalizeAnswer(other)} `);
  if (isAcronym(answer, other) || isAcronym(other, answer)) return true;
  if (mentioned) return false;
  // Tên ở ngôn ngữ kia thì nhận; cùng ngôn ngữ mà khác chữ thì thường là khái niệm khác.
  return hasAccents(answer) !== hasAccents(other);
}
