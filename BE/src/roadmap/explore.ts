/** "Tìm hiểu thêm" cho một chặng: tìm trang web theo từ khóa, xếp hạng theo nghĩa, đọc trang, nhờ AI rút ý bổ sung kèm link gốc. */
import { AiError, embed, isVietnamese } from "../ai/index.js";
import { readForStage, searchTerms, type SearchTerm } from "../ai/roadmap.js";
import { config } from "../config.js";
import { searchProvider, searchWeb, type SearchLanguage, type SearchResult } from "../sources/webSearch.js";
import { readWebPage } from "../sources/webPage.js";
import { ApiError } from "../utils/http.js";
import { words } from "../utils/search.js";
import { cosine, splitChunks } from "../utils/subjectIndex.js";

type StageInput = { title: string; topics: { title: string; points: string[]; keyword?: string | null; keywordEn?: string | null }[] };
export type WebSource = { title: string; url: string; points: string[] };

/** Số chủ đề trong chặng được đem đi tìm. */
const MAX_TOPICS = 3;
/** Phần của mỗi trang web gửi cho AI. */
const EXCERPT_CHARS = 4000;
/** Trang ngắn hơn mức này thường là trang lỗi hoặc cần JavaScript. */
const MIN_PAGE_CHARS = 300;
/** Đo trên 11 chặng của nhiều môn: trang đúng thường từ 0,5 trở lên, trang lạc đề dưới 0,42. Trang tiếng Anh thấp hơn vì khác ngôn ngữ với câu hỏi. */
const MIN_SCORE = 0.5;
const MIN_SCORE_EN = 0.47;
/** Trang kém trang tốt nhất của chủ đề quá mức này thì bỏ. */
const SCORE_GAP = 0.2;

/** Trang web thường dài hơn sức đọc của model: giữ đoạn mở đầu và các đoạn có nhiều từ khóa nhất, theo thứ tự trong trang. */
export function pickExcerpt(text: string, terms: string[], max = EXCERPT_CHARS) {
  const wanted = [...new Set(terms.flatMap(words))];
  const chunks = splitChunks(text).map((chunk, index) => {
    const found = new Set(words(chunk));
    return { chunk, index, score: index === 0 ? Infinity : wanted.filter((w) => found.has(w)).length };
  });
  let size = 0;
  return chunks
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .filter(({ chunk }) => {
      if (size + chunk.length > max) return false;
      size += chunk.length + 1;
      return true;
    })
    .sort((a, b) => a.index - b.index)
    .map((c) => c.chunk)
    .join("\n");
}

type Candidate = SearchResult & { language: SearchLanguage; topics: Set<number> };

/** Từ khóa của từng chủ đề; AI không đặt được thì dùng từ khóa rút lúc đọc tài liệu. */
async function termsOf(stage: StageInput, topics: StageInput["topics"]): Promise<SearchTerm[]> {
  const known = topics.map((t) => ({ term: t.keyword || t.title, termEn: t.keywordEn ?? "" }));
  try {
    const terms = await searchTerms(stage.title, topics);
    return known.map((k, i) => ({ term: terms[i].term || k.term, termEn: terms[i].termEn || k.termEn }));
  } catch (error) {
    if (error instanceof AiError && error.code === "AI_INVALID_OUTPUT") return known;
    throw error;
  }
}

/** Độ gần nghĩa của mỗi trang với từng chủ đề, hoặc null nếu máy chưa có model embedding. */
async function similarities(stage: StageInput, topics: StageInput["topics"], terms: SearchTerm[], pages: Candidate[]) {
  const queries = topics.map(
    (t, i) =>
      `Instruct: Given a study topic, retrieve encyclopedia articles that explain it\n` +
      `Query: ${stage.title}: ${t.title} (${terms[i].termEn || terms[i].term}). ${t.points.join(" ").slice(0, 600)}`,
  );
  try {
    const vectors = await embed([...queries, ...pages.map((p) => `${p.title}\n${p.snippet}`)]);
    return pages.map((_, i) => queries.map((_, k) => cosine(vectors[k], vectors[queries.length + i])));
  } catch (error) {
    if (!(error instanceof AiError)) throw error;
    console.warn("Ranking web pages by title only:", error.message);
    return null;
  }
}

/** Các trang nên đọc, trang đúng chủ đề nhất trước, xen kẽ để chủ đề nào cũng có phần. */
export async function findPages(stage: StageInput): Promise<{ pages: SearchResult[]; terms: SearchTerm[] }> {
  const topics = stage.topics.slice(0, MAX_TOPICS);
  const vietnamese = isVietnamese(stage.topics.map((t) => [t.title, ...t.points].join(" ")).join(" "));
  const terms = await termsOf(stage, topics);
  const wikipedia = searchProvider() === "Wikipedia";

  const found = new Map<string, Candidate>();
  let searched = false;
  let failure: unknown = null;
  // Lần lượt từng từ khóa, theo yêu cầu của Wikipedia với chương trình tự động.
  for (const [i, topic] of topics.entries()) {
    const { term, termEn } = terms[i];
    const queries = new Map<string, SearchLanguage>();
    // Wikipedia chỉ trả bài có đủ mọi từ nên tìm riêng từng cách gọi; máy tìm kiếm thì thêm tên chặng để rõ lĩnh vực.
    if (vietnamese) for (const q of wikipedia ? [...(i === 0 ? [stage.title] : []), term, topic.title] : [`${term} ${stage.title}`]) queries.set(q, "vi");
    if (termEn || !vietnamese) queries.set(termEn || term, "en");
    // Model nhỏ có khi đặt từ khóa mới tệ hơn từ khóa cũ: tìm cả hai, bước xếp hạng sẽ bỏ trang lạc đề.
    if (wikipedia && topic.keywordEn && topic.keywordEn.toLowerCase() !== termEn.toLowerCase()) queries.set(topic.keywordEn, "en");
    for (const [query, language] of queries) {
      try {
        for (const page of await searchWeb(query, language)) {
          const same = found.get(page.url);
          if (same) {
            same.topics.add(i);
            same.matches ||= page.matches;
          } else found.set(page.url, { ...page, language, topics: new Set([i]) });
        }
        searched = true;
      } catch (error) {
        failure = error;
      }
    }
  }
  if (!searched && failure) {
    if (failure instanceof ApiError && failure.code === "WEB_SEARCH_OFF") throw failure;
    console.warn("Web search failed:", (failure as Error).message);
    throw new ApiError(502, "WEB_SEARCH_FAILED", "Không tìm được trên mạng. Hãy kiểm tra kết nối Internet của máy chủ rồi thử lại.");
  }

  const candidates = [...found.values()];
  const scores = candidates.length ? await similarities(stage, topics, terms, candidates) : null;
  const lists = topics.map((_, k) => {
    if (!scores) return candidates.filter((c) => c.matches && c.topics.has(k));
    const ranked = candidates.map((page, i) => ({ page, score: scores[i][k] })).sort((a, b) => b.score - a.score);
    return ranked.filter((r) => r.score >= Math.max(r.page.language === "en" ? MIN_SCORE_EN : MIN_SCORE, ranked[0].score - SCORE_GAP)).map((r) => r.page);
  });
  const pages = new Map<string, SearchResult>();
  for (let rank = 0; rank < Math.max(0, ...lists.map((l) => l.length)); rank++) {
    for (const list of lists) if (list[rank] && !pages.has(list[rank].url)) pages.set(list[rank].url, list[rank]);
  }
  return { pages: [...pages.values()], terms };
}

export async function exploreStage(stage: StageInput, onProgress: (progress: number, message: string) => void) {
  onProgress(5, "Đang tìm trang liên quan...");
  const wanted = config.webSourcesPerStage;
  // Có trang không mở được hoặc lạc đề nên thử thêm vài trang dự phòng.
  const { pages: found, terms: searchedTerms } = await findPages(stage);
  const pages = found.slice(0, wanted * 2);
  const terms = [...stage.topics.map((t) => t.title), ...searchedTerms.flatMap((t) => [t.term, t.termEn])];
  const input = { title: stage.title, topics: stage.topics.map((t) => t.title), known: stage.topics.flatMap((t) => t.points) };

  const sources: WebSource[] = [];
  for (const [i, page] of pages.entries()) {
    if (sources.length >= wanted) break;
    onProgress(15 + Math.round((80 * i) / pages.length), `AI đang đọc “${page.title.slice(0, 80)}”...`);
    const content = await readWebPage(new URL(page.url)).catch(() => null);
    // Hai địa chỉ khác nhau có thể cùng chuyển hướng về một trang.
    if (!content || content.text.length < MIN_PAGE_CHARS || sources.some((s) => s.url === content.url)) continue;
    const points = await readForStage(input, { title: content.title, text: pickExcerpt(content.text, terms) });
    if (points.length) sources.push({ title: content.title, url: content.url, points });
  }
  return { sources, searchedAt: new Date() };
}
