/**
 * Lấy phụ đề (có sẵn hoặc tự động) của video YouTube. Không tải video hay âm thanh.
 *
 * YouTube không có API công khai cho phụ đề của video người khác, nên ở đây dùng cùng địa chỉ mà ứng dụng YouTube dùng,
 * không được thì đọc dữ liệu nhúng trong trang xem video. YouTube có thể đổi cách này bất cứ lúc nào; khi đó chỉ cần sửa file này.
 */
import { ApiError } from "../utils/http.js";
import { type HttpRequest, safeFetch } from "./safeFetch.js";

const CLIENT_VERSION = "20.10.38";
/** Gộp các dòng phụ đề (thường 2–4 giây) thành từng đoạn khoảng nửa phút. */
const BLOCK_SECONDS = 30;

export type Caption = { start: number; text: string };
export type YoutubeVideo = { title: string; url: string; captions: Caption[] };

type Track = { baseUrl: string; languageCode: string; kind?: string };
type Player = {
  videoDetails?: { title?: string };
  playabilityStatus?: { status?: string; reason?: string };
  captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Track[] } };
};

export const isYoutubeHost = (host: string) => /^((www|m|music)\.)?youtube(-nocookie)?\.com$|^youtu\.be$/i.test(host);

/** Mã video 11 ký tự trong link watch, youtu.be, shorts, live, embed; null nếu link không trỏ tới một video. */
export function youtubeVideoId(url: URL): string | null {
  if (!isYoutubeHost(url.hostname)) return null;
  const id =
    url.hostname.toLowerCase() === "youtu.be"
      ? url.pathname.split("/")[1]
      : (/^\/(?:shorts|live|embed|v)\/([^/]+)/.exec(url.pathname)?.[1] ?? url.searchParams.get("v"));
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** Ưu tiên tiếng Việt, rồi tiếng Anh; cùng ngôn ngữ thì phụ đề do người viết hơn phụ đề tự động. */
export function pickTrack(tracks: Track[]): Track | undefined {
  const score = (t: Track) =>
    (/^vi\b/i.test(t.languageCode) ? 4 : /^en\b/i.test(t.languageCode) ? 2 : 0) + (t.kind === "asr" ? 0 : 1);
  return [...tracks].sort((a, b) => score(b) - score(a))[0];
}

const decode = (text: string) =>
  text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

/** Phụ đề dạng JSON (json3) hoặc hai dạng XML: <p t="mili giây"> và <text start="giây">. */
export function parseCaptions(body: string): Caption[] {
  let lines: Caption[];
  if (body.trimStart().startsWith("{")) {
    const { events = [] } = JSON.parse(body) as { events?: { tStartMs?: number; segs?: { utf8?: string }[] }[] };
    lines = events.map((e) => ({ start: (e.tStartMs ?? 0) / 1000, text: (e.segs ?? []).map((s) => s.utf8 ?? "").join("") }));
  } else {
    lines = body
      .split(/(?=<(?:p|text)\s)/)
      .map((piece) => {
        const ms = /^<p\s[^>]*?\bt="(\d+)"/.exec(piece)?.[1];
        const seconds = /^<text\s[^>]*?\bstart="([\d.]+)"/.exec(piece)?.[1];
        // Phụ đề XML được mã hóa ký tự đặc biệt hai lần ("&amp;#39;").
        return { start: ms ? Number(ms) / 1000 : Number(seconds ?? NaN), text: decode(decode(piece.replace(/<[^>]*>/g, ""))) };
      })
      .filter((line) => !Number.isNaN(line.start));
  }
  const blocks: Caption[] = [];
  for (const { start, text } of lines) {
    const clean = text.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    const last = blocks.at(-1);
    if (last && start - last.start < BLOCK_SECONDS) last.text += ` ${clean}`;
    else blocks.push({ start, text: clean });
  }
  return blocks;
}

async function requestText(url: string, request?: HttpRequest) {
  const { status, body } = await safeFetch(new URL(url), request);
  if (status === 429) throw new ApiError(422, "YOUTUBE_BLOCKED", "YouTube đang chặn tạm thời vì máy chủ gọi quá nhiều. Hãy thử lại sau ít phút.");
  return status === 200 ? body.toString("utf8") : "";
}

async function playerFromApi(id: string): Promise<Player | null> {
  const text = await requestText("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": `com.google.android.youtube/${CLIENT_VERSION} (Linux; U; Android 14)` },
    body: JSON.stringify({ context: { client: { clientName: "ANDROID", clientVersion: CLIENT_VERSION } }, videoId: id }),
  });
  try {
    return JSON.parse(text) as Player;
  } catch {
    return null;
  }
}

/** Trang xem video có biến JavaScript `ytInitialPlayerResponse = {...};` chứa cùng dữ liệu. */
export function playerFromHtml(html: string): Player | null {
  const start = html.search(/ytInitialPlayerResponse\s*=\s*\{/);
  if (start < 0) return null;
  const from = html.indexOf("{", start);
  let depth = 0;
  let inString = false;
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(from, i + 1)) as Player;
      } catch {
        return null;
      }
    }
  }
  return null;
}

const tracksOf = (player: Player | null) => player?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];

async function readTrack(track: Track): Promise<Caption[]> {
  const url = new URL(track.baseUrl, "https://www.youtube.com");
  if (!isYoutubeHost(url.hostname)) return [];
  url.searchParams.set("fmt", "json3");
  try {
    return parseCaptions(await requestText(url.href));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return [];
  }
}

export async function readYoutube(id: string): Promise<YoutubeVideo> {
  let title = "";
  let status: Player["playabilityStatus"];
  let failure: unknown;
  const sources = [
    () => playerFromApi(id),
    async () => playerFromHtml(await requestText(`https://www.youtube.com/watch?v=${id}&hl=vi`)),
  ];
  for (const source of sources) {
    let player: Player | null = null;
    try {
      player = await source();
    } catch (error) {
      failure = error; // còn cách khác thì vẫn thử
    }
    title ||= player?.videoDetails?.title?.trim() ?? "";
    status = player?.playabilityStatus ?? status;
    const track = pickTrack(tracksOf(player));
    const captions = track ? await readTrack(track) : [];
    if (captions.length) return { title: title || `Video ${id}`, url: `https://www.youtube.com/watch?v=${id}`, captions };
  }
  if (status?.status === "LOGIN_REQUIRED") {
    throw new ApiError(422, "YOUTUBE_BLOCKED", "YouTube không cho máy chủ đọc video này: video riêng tư, giới hạn tuổi, hoặc YouTube đang yêu cầu xác minh. Hãy thử lại sau hoặc chọn video khác.");
  }
  if (status?.status && status.status !== "OK") {
    throw new ApiError(422, "YOUTUBE_UNAVAILABLE", "Không xem được video này (đã bị xóa, riêng tư hoặc bị chặn theo khu vực).");
  }
  if (!status && failure) throw failure;
  throw new ApiError(422, "YOUTUBE_NO_CAPTIONS", "Video này không có phụ đề nên AI không đọc được nội dung. Hãy chọn video có phụ đề (nút CC trên YouTube).");
}
