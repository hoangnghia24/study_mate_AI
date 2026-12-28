/**
 * Kiểm tra AI có đọc sót đoạn nào không. Model local (cả 3B lẫn 9B) hay bỏ hẳn một mục khi tài liệu dày đặc,
 * nhắc trong câu lệnh không đỡ, nên so bằng mã: đoạn nào hầu như không có từ riêng nào xuất hiện trong các chủ đề là bị sót.
 */
import type { TopicDraft } from "../ai/roadmap.js";
import { words } from "../utils/search.js";
import { splitChunks } from "../utils/subjectIndex.js";

export const PASSAGE_CHARS = 400;
/** Đoạn có ít từ riêng hơn mức này (tiêu đề, câu chuyển ý) thì không xét. */
const MIN_OWN_WORDS = 5;
const MIN_COVERED = 1 / 3;
/** Số cụm đọc lại cho mỗi phần, để tài liệu dài không mất quá nhiều lượt gọi AI. */
const MAX_REREADS = 4;

/** Các đoạn của tài liệu, mỗi từ kèm số đoạn chứa nó: từ càng ít đoạn có thì càng nói rõ đoạn đó. */
function passages(text: string) {
  const list = splitChunks(text, PASSAGE_CHARS).map((passage) => ({ passage, words: new Set(words(passage)) }));
  const count = new Map<string, number>();
  for (const p of list) for (const w of p.words) count.set(w, (count.get(w) ?? 0) + 1);
  return { list, count };
}

const topicWords = (topic: TopicDraft) => new Set(words([topic.title, ...topic.points].join(" ")));

/** Các đoạn chưa có trong chủ đề nào. */
export function missedPassages(text: string, topics: TopicDraft[]) {
  const { list, count } = passages(text);
  const covered = new Set(topics.flatMap((t) => [...topicWords(t)]));
  return list
    .filter((p) => {
      const own = [...p.words].filter((w) => count.get(w) === 1);
      return own.length >= MIN_OWN_WORDS && own.filter((w) => covered.has(w)).length < own.length * MIN_COVERED;
    })
    .map((p) => p.passage);
}

/** Gộp các đoạn bị sót thành vài cụm để đọc lại; ít đoạn thì mỗi đoạn một cụm. */
export function groupMissed(missed: string[]) {
  const size = Math.ceil(missed.length / MAX_REREADS);
  return Array.from({ length: Math.ceil(missed.length / (size || 1)) }, (_, i) => missed.slice(i * size, (i + 1) * size).join("\n"));
}

/** Xếp chủ đề theo chỗ nó xuất hiện trong tài liệu (đoạn có nhiều từ hiếm chung nhất). */
export function inDocumentOrder(text: string, topics: TopicDraft[]) {
  const { list, count } = passages(text);
  const place = (topic: TopicDraft) => {
    const has = topicWords(topic);
    const scores = list.map((p) => [...p.words].reduce((sum, w) => sum + (has.has(w) ? 1 / count.get(w)! : 0), 0));
    return scores.indexOf(Math.max(...scores));
  };
  return topics
    .map((topic) => ({ topic, at: place(topic) }))
    .sort((a, b) => a.at - b.at)
    .map((t) => t.topic);
}
