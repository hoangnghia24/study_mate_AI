/**
 * Tải trang web theo link người dùng dán vào.
 *
 * Người dùng quyết định địa chỉ nên phải chặn việc nhờ backend truy cập mạng nội bộ (lỗi SSRF): MongoDB, Ollama,
 * router, trang quản trị trong mạng LAN... Địa chỉ IP được kiểm tra ngay lúc kết nối (trong `lookup`), nên tên miền
 * trỏ về máy nội bộ hoặc đổi IP giữa chừng cũng bị chặn; mỗi lần chuyển hướng đều kiểm tra lại từ đầu.
 */
import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { ApiError } from "../utils/http.js";

const TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;
/** Dung lượng tối đa sau khi giải nén. */
const MAX_BYTES = 5 * 1024 * 1024;
const USER_AGENT = "Mozilla/5.0 (compatible; NoteImporter/1.0)";

const blocked = new BlockList();
for (const [range, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(range, prefix, "ipv4");
// IPv6: chỉ 2000::/3 là địa chỉ công khai; trong đó bỏ 6to4 và Teredo vì có thể bọc một địa chỉ IPv4 nội bộ.
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");
blocked.addSubnet("2001::", 23, "ipv6");
blocked.addSubnet("2001:db8::", 32, "ipv6");

export function isPublicAddress(address: string) {
  const version = isIP(address);
  if (version === 4) return !blocked.check(address, "ipv4");
  return version === 6 && publicV6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

const notAllowed = () => new ApiError(422, "URL_NOT_ALLOWED", "Không thể đọc link này vì nó trỏ tới mạng nội bộ.");
const unreachable = (message: string) => new ApiError(422, "URL_UNREACHABLE", message);

/** Link người dùng nhập → URL; null nếu không phải link http(s) thông thường. Thiếu "https://" thì tự thêm. */
export function parseUserUrl(input: string): URL | null {
  const text = input.trim();
  if (!text || text.length > 2000 || /\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z\d+-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password || url.port) return null;
    const host = url.hostname;
    if (!host.includes(".") && !host.startsWith("[")) return null;
    return url;
  } catch {
    return null;
  }
}

export type HttpRequest = { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string };
export type HttpResponse = { status: number; headers: http.IncomingHttpHeaders; body: Buffer };

/** Phân giải tên miền, chỉ trả về địa chỉ công khai; kết nối dùng đúng địa chỉ vừa kiểm tra. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 4);
    if (!addresses.length || !addresses.every((a) => network.isPublicAddress(a.address))) return callback(notAllowed(), "", 4);
    if (options.all) return (callback as unknown as (e: null, a: typeof addresses) => void)(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

function decompress(response: http.IncomingMessage): Readable {
  const encoding = response.headers["content-encoding"]?.toLowerCase();
  const decoder =
    encoding === "gzip" ? createGunzip() : encoding === "br" ? createBrotliDecompress() : encoding === "deflate" ? createInflate() : null;
  if (!decoder) return response;
  response.on("error", (error) => decoder.destroy(error));
  return response.pipe(decoder);
}

/** Gửi đúng một request (không theo chuyển hướng). */
function sendRequest(url: URL, { method = "GET", headers, body }: HttpRequest = {}): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    // Link ghi thẳng địa chỉ IP thì Node không gọi `lookup`, phải kiểm tra ở đây.
    if (isIP(host) && !network.isPublicAddress(host)) return reject(notAllowed());
    const request = (url.protocol === "https:" ? https : http).request(
      url,
      {
        method,
        // Luôn mở kết nối mới, không dùng lại kết nối cũ, để lần nào cũng qua bước kiểm tra địa chỉ.
        agent: false,
        lookup: publicLookup,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
          "Accept-Language": "vi,en;q=0.8",
          "Accept-Encoding": "gzip, deflate, br",
          ...headers,
          ...(body !== undefined && { "Content-Length": String(Buffer.byteLength(body)) }),
        },
      },
      (response) => {
        const stream = decompress(response);
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) {
            reject(new ApiError(422, "URL_TOO_LARGE", `Trang web quá lớn (tối đa ${MAX_BYTES / 1024 / 1024} MB).`));
            request.destroy();
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }));
        stream.on("error", reject);
      },
    );
    request.on("error", reject);
    request.end(body);
  });
}

/** Phần chạm vào mạng thật, để test thay bằng bản giả lập. */
export const network = { send: sendRequest, isPublicAddress };

/** Tải một địa chỉ, theo tối đa 5 lần chuyển hướng. Lỗi mạng đổi thành thông báo dễ hiểu. */
export async function safeFetch(start: URL, request: HttpRequest = {}): Promise<HttpResponse & { url: URL }> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let response: HttpResponse;
    try {
      response = await network.send(url, request);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      const { name, code } = error as { name?: string; code?: string };
      if (name === "TimeoutError" || name === "AbortError") throw unreachable(`Trang ${url.hostname} không trả lời trong ${TIMEOUT_MS / 1000} giây.`);
      if (code === "ENOTFOUND" || code === "EAI_AGAIN") throw unreachable(`Không tìm thấy trang ${url.hostname}. Hãy kiểm tra lại link và kết nối Internet của máy chủ.`);
      throw unreachable(`Không kết nối được tới ${url.hostname}.`);
    }
    const location = response.status >= 300 && response.status < 400 ? response.headers.location : undefined;
    if (!location) return { ...response, url };
    const next = URL.canParse(location, url) ? parseUserUrl(new URL(location, url).href) : null;
    if (!next) throw unreachable("Trang web chuyển hướng tới một địa chỉ không hợp lệ.");
    url = next;
  }
  throw unreachable("Trang web chuyển hướng quá nhiều lần.");
}
