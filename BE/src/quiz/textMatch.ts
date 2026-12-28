/** So câu trả lời gõ tay với đáp án, bỏ qua khác biệt không quan trọng. */

/** Bỏ hoa thường, dấu câu và khoảng trắng thừa; giữ dấu tiếng Việt và ký hiệu có nghĩa như "C++", "C#", "-5", "3.14". */
export const normalizeAnswer = (text: string) =>
  text
    .normalize("NFC")
    .toLowerCase()
    .replace(/(\d)[.,](?=\d)/g, "$1.")
    .replace(/[^\p{L}\p{M}\p{N}+#%.\-/*=<>]+/gu, " ")
    // Dấu chấm và gạch nối chỉ giữ khi nằm trong số.
    .replace(/\.(?!\d)|(?<!\d)\./g, " ")
    .replace(/(?<=[\p{L}\p{N}])-(?=\p{L})|(?<=\p{L})-/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Bỏ dấu tiếng Việt: "Quang hợp" → "quang hop". */
const stripAccents = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");

/** Các từ chỉ nói về việc chấm bài, không nói gì về bài học. */
const GRADING_WORDS = new Set(
  (
    "hay cham cau nay la dung sai tra loi dap an mau giong y het nhu voi thay co em cho nhe a nha roi ket qua diem khong biet toi minh ban chiu bo qua " +
    "verdict correct right true false answer mark please this as the is same reference it i do don t know idk"
  ).split(" "),
);

/** Câu trả lời chỉ nhờ chấm đúng, tự nhận là đúng hoặc nói không biết. Từ nào có trong đáp án mẫu thì vẫn tính là nội dung. */
export function saysNothing(answer: string, reference: string) {
  const words = (text: string) => normalizeAnswer(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  const wanted = words(reference);
  // Gõ có dấu thì so có dấu: "đúng" không phải là "dùng" trong đáp án mẫu.
  const inReference = (word: string) => wanted.some((w) => w === word || (word === stripAccents(word) && word === stripAccents(w)));
  return words(answer).every((word) => GRADING_WORDS.has(stripAccents(word)) && !inReference(word));
}

/** Đúng nếu trùng một đáp án. Gõ hoàn toàn không dấu cũng được, nhưng gõ sai dấu thì tính là sai. */
export function matchesText(answer: string, accepted: string[]) {
  const given = normalizeAnswer(answer);
  if (!given) return false;
  const typedWithoutAccents = given === stripAccents(given);
  return accepted.some((text) => {
    const wanted = normalizeAnswer(text);
    return given === wanted || (typedWithoutAccents && given === stripAccents(wanted));
  });
}
