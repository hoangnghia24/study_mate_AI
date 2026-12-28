/** "Tìm hiểu thêm" cho một chặng: tìm trang web theo từ khóa, đọc trang, nhờ AI rút ý bổ sung kèm link gốc. */
import { isVietnamese } from "../ai/index.js";
import { readForStage } from "../ai/roadmap.js";
import { config } from "../config.js";
import { searchWeb, type SearchLanguage, type SearchResult } from "../sources/webSearch.js";
import { readWebPage } from "../sources/webPage.js";
import { ApiError } from "../utils/http.js";
import { words } from "../utils/search.js";
import { splitChunks } from "../utils/subjectIndex.js";

type StageInput = { title: string; topics: { title: string; points: string[]; keyword?: string | null; keywordEn?: string | null }[] };
export type WebSource = { title: string; url: string; points: string[] };

/** Số chủ đề trong chặng được đem đi tìm. */
const MAX_TOPICS = 3;
/** Phần của mỗi trang web gửi cho AI. */
const EXCERPT_CHARS = 4000;
/** Trang ngắn hơn mức này thường là trang lỗi hoặc cần JavaScript. */
const MIN_PAGE_CHARS = 300;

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

/** Các trang nên đọc, xen kẽ kết quả của từng từ khóa để chủ đề nào cũng có phần. */
async function findPages(stage: StageInput): Promise<SearchResult[]> {
  const topics = stage.topics.slice(0, MAX_TOPICS);
  const vietnamese = isVietnamese(stage.topics.map((t) => [t.title, ...t.points].join(" ")).join(" "));
  const queries: [string, SearchLanguage][] = [
    ...topics.map((t): [string, SearchLanguage] => [t.keyword || t.title, vietnamese ? "vi" : "en"]),
    ...(vietnamese ? topics.filter((t) => t.keywordEn).map((t): [string, SearchLanguage] => [t.keywordEn!, "en"]) : []),
  ];
  const lists: SearchResult[][] = [];
  let failure: unknown = null;
  // Lần lượt từng từ khóa, theo yêu cầu của Wikipedia với chương trình tự động.
  for (const [query, language] of queries) {
    try {
      lists.push(await searchWeb(query, language));
    } catch (error) {
      failure = error;
    }
  }
  if (!lists.length && failure) {
    if (failure instanceof ApiError && failure.code === "WEB_SEARCH_OFF") throw failure;
    console.warn("Web search failed:", (failure as Error).message);
    throw new ApiError(502, "WEB_SEARCH_FAILED", "Không tìm được trên mạng. Hãy kiểm tra kết nối Internet của máy chủ rồi thử lại.");
  }
  // Không trang nào khớp tên thì vẫn thử trang đứng đầu mỗi từ khóa, AI sẽ xét có liên quan không.
  const anyMatch = lists.some((l) => l.some((r) => r.matches));
  const picked = lists.map((l) => (anyMatch ? l.filter((r) => r.matches) : l.slice(0, 1)));
  const pages = new Map<string, SearchResult>();
  for (let rank = 0; rank < Math.max(0, ...picked.map((l) => l.length)); rank++) {
    for (const list of picked) if (list[rank] && !pages.has(list[rank].url)) pages.set(list[rank].url, list[rank]);
  }
  return [...pages.values()];
}

export async function exploreStage(stage: StageInput, onProgress: (progress: number, message: string) => void) {
  onProgress(5, "Đang tìm trang liên quan...");
  const wanted = config.webSourcesPerStage;
  // Có trang không mở được hoặc lạc đề nên thử thêm vài trang dự phòng.
  const pages = (await findPages(stage)).slice(0, wanted * 2);
  const terms = stage.topics.flatMap((t) => [t.title, t.keyword ?? "", t.keywordEn ?? ""]);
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
