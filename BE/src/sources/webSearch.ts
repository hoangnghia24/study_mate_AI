/**
 * Tìm trang web theo từ khóa cho lộ trình ôn. Chỉ từ khóa, tên chặng và tên chủ đề được gửi ra ngoài, không gửi nội dung ghi chú.
 *
 * - Wikipedia: mặc định, miễn phí, không cần khóa.
 * - Tavily (TAVILY_API_KEY) hoặc SearXNG tự chạy (SEARXNG_URL): tìm trên cả web. Dịch vụ lỗi hoặc hết lượt thì dùng Wikipedia.
 */
import { config } from "../config.js";
import { ApiError } from "../utils/http.js";
import { words } from "../utils/search.js";
import { parseUserUrl, safeFetch } from "./safeFetch.js";

export type SearchLanguage = "vi" | "en";
/**
 * `snippet`: đoạn mở đầu hoặc đoạn trích, để xét trang có đúng chủ đề không trước khi tải cả trang.
 * `matches`: tên trang khớp từ khóa, chỉ dùng khi máy không có model embedding.
 */
export type SearchResult = { title: string; url: string; snippet: string; matches: boolean };

const TIMEOUT_MS = 20_000;
const RESULTS = 8;
const SNIPPET_CHARS = 600;
const MAX_WAIT_SECONDS = 60;

/** Tên dịch vụ đang dùng, hoặc null nếu tắt (WEB_SEARCH=off). */
export function searchProvider(): "Tavily" | "SearXNG" | "Wikipedia" | null {
  if (config.webSearchOff) return null;
  if (config.tavilyApiKey) return "Tavily";
  return config.searxngUrl ? "SearXNG" : "Wikipedia";
}

/** Tên trang có ít nhất nửa số từ của từ khóa. Model nhỏ hay nhận cả trang lạc đề, nên lọc trước bằng mã. */
export function titleMatches(title: string, query: string) {
  const wanted = [...new Set(words(query))];
  const found = new Set(words(title));
  return wanted.length > 0 && wanted.filter((w) => found.has(w)).length >= wanted.length / 2;
}

type WikiPage = { index: number; title: string; fullurl: string; extract?: string; pageprops?: object };

async function searchWikipedia(query: string, language: SearchLanguage): Promise<SearchResult[]> {
  const url = new URL(`https://${language}.wikipedia.org/w/api.php`);
  url.search = String(
    new URLSearchParams({
      action: "query", format: "json", formatversion: "2", generator: "search", gsrsearch: query, gsrlimit: String(RESULTS),
      // Trang định hướng chỉ liệt kê các nghĩa của một từ, không có nội dung để đọc.
      prop: "info|pageprops|extracts", inprop: "url", ppprop: "disambiguation",
      exintro: "1", explaintext: "1", exchars: String(SNIPPET_CHARS), exlimit: "max",
    }),
  );
  const send = () => safeFetch(url, { headers: { Accept: "application/json" } });
  let { status, headers, body } = await send();
  // Wikipedia báo gọi quá nhanh và cho biết cần chờ bao lâu: việc này chạy nền nên chờ được một lần.
  const wait = Number(headers["retry-after"]);
  if (status === 429 && wait >= 0 && wait <= MAX_WAIT_SECONDS) {
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    ({ status, body } = await send());
  }
  if (status !== 200) throw new Error(`Wikipedia HTTP ${status}`);
  const data = JSON.parse(body.toString("utf8")) as { query?: { pages?: WikiPage[] }; error?: { info?: string } };
  if (data.error) throw new Error(`Wikipedia: ${data.error.info}`);
  const pages = data.query?.pages ?? [];
  return pages
    .filter((p) => !p.pageprops)
    .sort((a, b) => a.index - b.index)
    .map((p) => ({ title: p.title, url: p.fullurl, snippet: p.extract ?? "", matches: titleMatches(p.title, query) }));
}

/** Gọi dịch vụ do quản trị viên cấu hình (có thể nằm trên máy này nên không qua safeFetch). */
async function fetchResults(url: string | URL, init?: RequestInit): Promise<SearchResult[]> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const { results } = (await response.json()) as { results?: { title?: unknown; url?: unknown; content?: unknown }[] };
  return (results ?? []).slice(0, RESULTS).flatMap((r) => {
    const link = typeof r.url === "string" ? parseUserUrl(r.url) : null;
    return link ? [{ title: String(r.title ?? link.hostname), url: link.href, snippet: String(r.content ?? "").slice(0, SNIPPET_CHARS), matches: true }] : [];
  });
}

function searchTavily(query: string) {
  return fetchResults("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.tavilyApiKey}` },
    body: JSON.stringify({ query, max_results: RESULTS, search_depth: "basic" }),
  });
}

function searchSearxng(query: string, language: SearchLanguage) {
  const url = new URL("search", config.searxngUrl!);
  url.search = String(new URLSearchParams({ q: query, language, format: "json" }));
  return fetchResults(url);
}

export async function searchWeb(query: string, language: SearchLanguage): Promise<SearchResult[]> {
  const provider = searchProvider();
  if (!provider) throw new ApiError(422, "WEB_SEARCH_OFF", "Máy chủ đang tắt tính năng tìm trên mạng.");
  if (provider !== "Wikipedia") {
    try {
      return await (provider === "Tavily" ? searchTavily(query) : searchSearxng(query, language));
    } catch (error) {
      console.warn(`${provider} search failed, using Wikipedia instead:`, (error as Error).message);
    }
  }
  return searchWikipedia(query, language);
}
