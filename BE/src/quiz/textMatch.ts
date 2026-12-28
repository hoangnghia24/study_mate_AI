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
