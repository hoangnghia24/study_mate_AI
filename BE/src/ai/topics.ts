/** Chủ đề của câu hỏi: AI gắn khi tạo quiz, dùng để tìm phần người học hay sai. */

export type QuizFocus = {
  /** Chỉ hỏi về các chủ đề này (quiz theo phần yếu). */
  topics?: string[];
  /** Chủ đề đã dùng ở các quiz trước của ghi chú: ưu tiên dùng lại để cùng một phần không bị tách thành nhiều tên. */
  knownTopics?: string[];
  /** Câu người học đã làm sai trong các chủ đề trên. */
  missed?: string[];
  /** Câu hỏi đã có ở các quiz trước, không hỏi lại. */
  avoid?: string[];
};

export const TOPIC_MAX = 60;

/** So sánh tên chủ đề không phân biệt hoa thường và khoảng trắng thừa. */
export const topicKey = (topic: string) => topic.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** Quiz theo phần yếu: ép AI chọn đúng một trong các chủ đề đã cho. */
export const topicSchema = (focus: QuizFocus = {}) =>
  focus.topics?.length ? { type: "string", enum: focus.topics } : { type: "string" };

/**
 * Bắt AI liệt kê các phần của ghi chú trước khi viết câu hỏi (đặt đầu JSON).
 * Không có bước này thì qwen2.5:3b gắn mọi câu cùng một chủ đề là tên cả bài.
 */
export const topicListSchema = (focus: QuizFocus = {}): Record<string, object> =>
  focus.topics?.length ? {} : { topics: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 8 } };

/** Các từ không đổi nghĩa chủ đề: "Khái niệm tiến trình", "Định nghĩa tiến trình" và "Tiến trình" là một phần. */
const FILLER = /(?<![\p{L}\d])(khái niệm|định nghĩa|tổng quan|giới thiệu|về|của|các|definition|concept|overview|introduction|of|the|to)(?![\p{L}\d])/gu;
const topicWords = (topic: string) => topicKey(topic).replace(FILLER, " ").trim().split(/\s+/).filter(Boolean);

/**
 * Hai tên có chỉ cùng một phần kiến thức không. Model hay đặt lại tên hơi khác ở quiz sau,
 * ví dụ "Thuật toán FCFS" và "Thuật toán lập lịch FCFS". Khác số thứ tự ("Định luật 1", "Định luật 2") thì vẫn là hai phần.
 */
export function sameTopic(a: string, b: string): boolean {
  const [short, long] = [topicWords(a), topicWords(b)].sort((x, y) => x.length - y.length);
  if (!short.length) return topicKey(a) === topicKey(b);
  if (short.join(" ") === long.join(" ")) return true;
  if (short.length < 3 || short[0] !== long[0] || short.at(-1) !== long.at(-1)) return false;
  const extra: string[] = [];
  let i = 0;
  for (const word of long) {
    if (word === short[i]) i++;
    else extra.push(word);
  }
  return i === short.length && extra.every((word) => !/^(\d+|[ivx]+|không|phi|non|not)$/.test(word));
}

/** Tên chủ đề gọn; trùng chủ đề đã có thì dùng lại đúng cách viết cũ. AI trả sai kiểu thì để trống. */
export function cleanTopic(raw: unknown, focus: QuizFocus = {}): string {
  if (typeof raw !== "string") return "";
  const topic = raw.normalize("NFC").trim().replace(/\s+/g, " ").replace(/[.:;,]+$/, "").slice(0, TOPIC_MAX).trim();
  const known = [...(focus.topics ?? []), ...(focus.knownTopics ?? [])];
  const same = known.find((t) => topicKey(t) === topicKey(topic)) ?? known.find((t) => sameTopic(t, topic));
  if (same) return same;
  // Model nhỏ đôi khi trả mã kiểu "pha-toi". Để trống, người học bấm "Để AI xếp chủ đề" sau.
  return /^[a-z0-9]+([-_][a-z0-9]+)+$/.test(topic) ? "" : topic;
}

/** Phần prompt nói về chủ đề, dùng chung cho mọi dạng câu hỏi. */
export function topicRule(focus: QuizFocus = {}): string {
  if (focus.topics?.length) {
    return (
      `Người học đang yếu các chủ đề sau, CHỈ hỏi về chúng: ${focus.topics.map((t) => `"${t}"`).join(", ")}. ` +
      "topic là chủ đề của câu, chọn trong danh sách đó. "
    );
  }
  const known = focus.knownTopics?.length ? `Ưu tiên dùng lại các tên đã có nếu hợp: ${focus.knownTopics.map((t) => `"${t}"`).join(", ")}. ` : "";
  return (
    "Đầu tiên liệt kê vào topics tên các phần kiến thức khác nhau trong ghi chú, mỗi tên 2 đến 6 từ, viết như tiêu đề trong vở (có khoảng trắng, đủ dấu), không dùng tên chung của cả bài. " +
    known +
    "topic của mỗi câu là một tên trong topics, đúng với nội dung câu đó. "
  );
}

/** Danh sách câu không được hỏi lại và câu đã làm sai, gắn vào cuối ghi chú gửi AI. `created` là các câu vừa tạo ở lượt trước. */
export function avoidText(created: string[], focus: QuizFocus = {}): string {
  const list = (items: string[]) => items.map((q) => `- ${q.slice(0, 120)}`).join("\n");
  const missed = focus.missed?.length
    ? `\n\nNgười học đã làm sai các câu sau. Hãy hỏi kiến thức đó theo cách khác, KHÔNG chép lại câu:\n${list(focus.missed)}`
    : "";
  const avoid = [...(focus.avoid ?? []), ...created];
  return missed + (avoid.length ? `\n\nCác câu hỏi đã có, KHÔNG được hỏi lại hoặc hỏi ý tương tự:\n${list(avoid)}` : "");
}
