/** Test nhập tài liệu từ Excel, bảng Word, ghi chú diễn giả PowerPoint, video YouTube và trang web. */
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { gzipSync } from "node:zlib";
import { strToU8, zipSync } from "fflate";
import supertest from "supertest";
import { ollama, setup } from "./helpers.js";

const V = "/api/v1";
const LONG = "Giao thức TCP là giao thức hướng kết nối của tầng giao vận, dùng bắt tay ba bước để thiết lập kết nối tin cậy. ".repeat(3);

const { app, teardown } = await setup();
const { readDocx, readPptx, readXlsx, splitSheet } = await import("../src/pdf/officeText.js");
const { formatTime } = await import("../src/pdf/importJob.js");
const { extractArticleInWorker } = await import("../src/sources/article.js");
const { isPublicAddress, network, parseUserUrl, safeFetch } = await import("../src/sources/safeFetch.js");
const { decodeHtml } = await import("../src/sources/webPage.js");
const { parseCaptions, pickTrack, playerFromHtml, youtubeVideoId } = await import("../src/sources/youtube.js");
const { resetAiRateLimit } = await import("../src/utils/rateLimit.js");
const api = supertest(app);

type Auth = { Authorization: string };
let auth: Auth;
let subjectId: string;

before(async () => {
  const user = await api.post(`${V}/auth/register`).send({ name: "Lan", email: "lan@test.vn", password: "meo-an-ca-7" });
  auth = { Authorization: `Bearer ${user.body.data.token}` };
  subjectId = (await api.post(`${V}/subjects`).set(auth).send({ name: "Mạng", color: "#112233" })).body.data.id;
});
after(teardown);
beforeEach(resetAiRateLimit);

async function finish(id: string) {
  for (let i = 0; i < 200; i++) {
    const job = (await api.get(`${V}/notes/import-pdf/${id}`).set(auth)).body.data;
    if (job.status === "done" || job.status === "failed") return job;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error("Import timed out");
}
const getNote = async (id: string) => (await api.get(`${V}/notes/${id}`).set(auth)).body.data;
const zip = (files: Record<string, string>) => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));

/* ---------- Word, PowerPoint ---------- */

const wp = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const wc = (body: string) => `<w:tc>${body}</w:tc>`;

test("Word: mỗi hàng của bảng nằm trên một dòng, kể cả bảng lồng nhau", () => {
  const inner = `<w:tbl><w:tr>${wc(wp("x"))}${wc(wp("y"))}</w:tr></w:tbl>`;
  const body =
    wp("Trước bảng") +
    `<w:tbl><w:tr>${wc(wp("Tầng"))}${wc(wp("Giao") + wp("thức"))}</w:tr><w:tr>${wc(wp("4"))}${wc(inner + wp("TCP"))}</w:tr></w:tbl>` +
    wp("Sau bảng");
  const text = readDocx(new Uint8Array(zip({ "word/document.xml": `<w:document><w:body>${body}</w:body></w:document>` })));
  assert.equal(text, "Trước bảng\nTầng | Giao thức\n4 | x | y TCP\nSau bảng");
});

test("PowerPoint: kèm ghi chú diễn giả, bỏ số trang trên trang ghi chú", () => {
  const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`;
  const shape = (type: string, text: string) => `<p:sp><p:ph type="${type}"/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sp>`;
  const slides = readPptx(
    new Uint8Array(
      zip({
        "ppt/presentation.xml": '<p:sldId id="1" r:id="r1"/><p:sldId id="2" r:id="r2"/>',
        "ppt/_rels/presentation.xml.rels": rel("r1", "slide", "slides/slide1.xml") + rel("r2", "slide", "slides/slide2.xml"),
        "ppt/slides/slide1.xml": shape("title", "TCP"),
        "ppt/slides/slide2.xml": shape("title", "UDP"),
        "ppt/slides/_rels/slide1.xml.rels": rel("a", "slideLayout", "../slideLayouts/slideLayout1.xml") + rel("b", "notesSlide", "../notesSlides/notesSlide7.xml"),
        "ppt/notesSlides/notesSlide7.xml": shape("body", "Nhấn mạnh bắt tay ba bước") + shape("sldNum", "1"),
      }),
    ),
  );
  assert.deepEqual(slides, ["TCP\nGhi chú diễn giả: Nhấn mạnh bắt tay ba bước", "UDP"]);
});

/* ---------- Excel ---------- */

const workbook = (sheet: string, extra: Record<string, string> = {}) =>
  zip({
    "xl/workbook.xml":
      '<workbook><sheets><sheet name="Điểm &amp; lịch" sheetId="1" r:id="rId1"/><sheet name="Nháp" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    "xl/sharedStrings.xml": "<sst><si><t>Môn</t></si><si><r><t>Mạng </t></r><r><t>máy tính</t></r><rPh><t>bỏ</t></rPh></si><si><t/></si></sst>",
    "xl/styles.xml":
      '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy\\ hh:mm"/><numFmt numFmtId="165" formatCode="&quot;đồng&quot;\\ #,##0"/></numFmts>' +
      '<cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="9"/><xf numFmtId="165"/></cellXfs></styleSheet>',
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
    "xl/worksheets/sheet2.xml": '<worksheet><row><c t="str"><v>bí mật</v></c></row></worksheet>',
    ...extra,
  });

describe("Excel", () => {
  test("đọc chữ dùng chung, ngày giờ, phần trăm, công thức, ô trống; bỏ sheet ẩn", () => {
    const [sheet, ...others] = readXlsx(
      new Uint8Array(
        workbook(
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Ngày thi</t></is></c></row>' +
            '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="C2" s="1"><v>46379</v></c><c r="D2" s="2"><v>46379.5</v></c><c r="E2" s="3"><v>0.856</v></c></row>' +
            '<row r="3"><c r="A3"/></row>' +
            '<row r="4"><c r="A4"><f>0.1+0.2</f><v>0.30000000000000004</v></c><c r="B4" t="b"><v>1</v></c><c r="C4" s="4"><v>5000</v></c></row>',
        ),
      ),
    );
    assert.equal(others.length, 0);
    assert.equal(sheet.name, "Điểm & lịch");
    assert.deepEqual(sheet.rows, ["Môn |  | Ngày thi", "Mạng máy tính |  | 23/12/2026 | 23/12/2026 12:00 | 85.6%", "0.3 | Đúng | 5000"]);
  });

  test("đọc được file có tiền tố namespace", () => {
    const data = workbook("", { "xl/worksheets/sheet1.xml": '<x:worksheet><x:row><x:c t="str"><x:v>Tổng</x:v></x:c></x:row></x:worksheet>' });
    assert.deepEqual(readXlsx(new Uint8Array(data))[0].rows, ["Tổng"]);
  });

  test("bảng dài được cắt theo hàng, đoạn nào cũng có hàng tiêu đề", () => {
    const rows = ["DANH SÁCH LỚP", "Mã | Tên", ...Array.from({ length: 300 }, (_, i) => `${i} | Sinh viên ${i}`)];
    const blocks = splitSheet({ name: "Lớp", rows }, 1000);
    assert.ok(blocks.length > 3 && blocks.every((b) => b.length <= 1000 && b.includes("Mã | Tên")));
    for (let i = 0; i < 300; i++) assert.ok(blocks.some((b) => b.split("\n").includes(`${i} | Sinh viên ${i}`)));
    assert.deepEqual(splitSheet({ name: "Trống", rows: [] }, 1000), []);
  });

  test("tạo ghi chú từ Excel; file Office đời cũ báo cách xử lý", async () => {
    const upload = (file: Buffer, name: string) => api.post(`${V}/notes/import-pdf`).set(auth).field("subjectId", subjectId).attach("file", file, { filename: name });
    const file = workbook(`<row r="1"><c r="A1" t="str"><v>${LONG}</v></c></row>`);
    const job = await finish((await upload(file, "Điểm.xlsx")).body.data.id);
    assert.equal(job.status, "done", JSON.stringify(job.error));
    const note = await getNote(job.noteId);
    assert.match(note.content, /📊 Ý chính rút ra từ file Excel "Điểm.xlsx" \(1 sheet\)<\/h2>/);
    assert.deepEqual(note.source, { kind: "xlsx", name: "Điểm.xlsx", url: null });
    assert.ok(ollama.calls.at(-1)!.content.startsWith('Sheet "Điểm & lịch"'));

    const old = await upload(Buffer.from("d0cf11e0a1b11ae1" + "00".repeat(600), "hex"), "cu.xls");
    assert.equal(old.status, 400);
    assert.match(old.body.error.details.file, /đời cũ.*\.xlsx/);
  });
});

/* ---------- Tải trang web an toàn ---------- */

describe("Chặn truy cập mạng nội bộ", () => {
  test("phân biệt địa chỉ công khai và nội bộ", () => {
    for (const ip of ["8.8.8.8", "113.161.1.1", "2606:4700::1111"]) assert.ok(isPublicAddress(ip), ip);
    const internal = [
      "127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
      "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "không phải ip",
    ];
    for (const ip of internal) assert.ok(!isPublicAddress(ip), ip);
  });

  test("chỉ nhận link http(s) thông thường", () => {
    assert.equal(parseUserUrl(" vi.wikipedia.org/wiki/TCP ")?.href, "https://vi.wikipedia.org/wiki/TCP");
    assert.equal(parseUserUrl("http://example.com/a?b=1")?.href, "http://example.com/a?b=1");
    for (const bad of ["", "xin chào", "ftp://a.com/x", "file:///etc/passwd", "javascript:alert(1)", "http://localhost/", "localhost:4000", "http://a.com:27017/", "a.com:8080/x", "https://u:p@a.com/"]) {
      assert.equal(parseUserUrl(bad), null, bad);
    }
  });

  test("không gửi request tới IP nội bộ, kể cả viết dạng số hoặc qua tên miền", async () => {
    // Các địa chỉ này đi qua đúng đoạn mã kết nối thật; bị chặn trước khi mở kết nối.
    for (const link of ["http://127.0.0.1/", "http://2130706433.", "http://[::1]/", "http://169.254.169.254/latest/meta-data/"]) {
      const url = new URL(link);
      await assert.rejects(safeFetch(url), { code: "URL_NOT_ALLOWED" }, link);
    }
  });
});

describe("Tải trang qua HTTP thật (máy chủ thử trên máy)", () => {
  const original = { ...network };
  let server: http.Server;
  let base: string;
  before(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/gzip") {
        res.setHeader("Content-Encoding", "gzip");
        return res.end(gzipSync("xin chào"));
      }
      if (req.url === "/bom") {
        // 20 MB nén còn vài chục KB.
        res.setHeader("Content-Encoding", "gzip");
        return res.end(gzipSync(Buffer.alloc(20 * 1024 * 1024)));
      }
      res.end("ok");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    network.isPublicAddress = () => true;
  });
  after(() => {
    Object.assign(network, original);
    server.close();
  });

  test("giải nén gzip; dừng khi nội dung giải nén quá lớn", async () => {
    assert.equal((await safeFetch(new URL(`${base}/gzip`))).body.toString(), "xin chào");
    await assert.rejects(safeFetch(new URL(`${base}/bom`)), { code: "URL_TOO_LARGE" });
  });

  test("tên miền được kiểm tra địa chỉ lúc kết nối", async () => {
    const byName = new URL(base.replace("127.0.0.1", "localhost"));
    assert.equal((await safeFetch(byName)).body.toString(), "ok");
    network.isPublicAddress = isPublicAddress;
    await assert.rejects(safeFetch(byName), { code: "URL_NOT_ALLOWED" });
    network.isPublicAddress = () => true;
  });

  test("máy chủ không chạy thì báo lỗi dễ hiểu", async () => {
    await assert.rejects(safeFetch(new URL("http://127.0.0.1:1/")), { code: "URL_UNREACHABLE", message: "Không kết nối được tới 127.0.0.1." });
  });
});

/* ---------- YouTube ---------- */

describe("YouTube: đọc link và phụ đề", () => {
  test("lấy mã video từ mọi dạng link", () => {
    const id = "abcDEF_-123";
    for (const link of [
      `https://www.youtube.com/watch?v=${id}&t=30s`, `https://www.youtube.com/watch?list=PL1&v=${id}`, `https://youtu.be/${id}?si=x`,
      `https://m.youtube.com/watch?v=${id}`, `https://youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}?feature=share`,
      `https://www.youtube.com/embed/${id}`,
    ]) assert.equal(youtubeVideoId(new URL(link)), id, link);
    for (const link of ["https://www.youtube.com/@kenh", "https://www.youtube.com/playlist?list=PL1", "https://youtu.be/", `https://youtube.com.evil.vn/watch?v=${id}`]) {
      assert.equal(youtubeVideoId(new URL(link)), null, link);
    }
  });

  test("ưu tiên phụ đề tiếng Việt, rồi tiếng Anh, bản người viết trước bản tự động", () => {
    const t = (languageCode: string, kind?: string) => ({ baseUrl: languageCode + (kind ?? ""), languageCode, kind });
    assert.equal(pickTrack([t("en"), t("vi", "asr"), t("vi")])?.baseUrl, "vi");
    assert.equal(pickTrack([t("en"), t("vi", "asr")])?.baseUrl, "viasr");
    assert.equal(pickTrack([t("ja"), t("en-US", "asr"), t("en")])?.baseUrl, "en");
    assert.equal(pickTrack([]), undefined);
  });

  test("đọc cả ba dạng phụ đề, gộp thành đoạn nửa phút", () => {
    const expected = [{ start: 0, text: "Xin chào các bạn" }, { start: 31, text: `Hôm nay học "TCP" & UDP` }];
    const json = JSON.stringify({
      events: [
        { tStartMs: 0, segs: [{ utf8: "Xin " }, { utf8: "chào" }] }, { tStartMs: 1000, segs: [{ utf8: "\n" }] }, { tStartMs: 2000 },
        { tStartMs: 5000, segs: [{ utf8: "các bạn" }] }, { tStartMs: 31000, segs: [{ utf8: 'Hôm nay học "TCP" & UDP' }] },
      ],
    });
    assert.deepEqual(parseCaptions(json), expected);
    assert.deepEqual(
      parseCaptions('<timedtext><body><p t="0" d="9"><s>Xin</s><s> chào</s></p><p t="5000" d="9">các bạn</p><p t="31000" d="9">Hôm nay học &quot;TCP&quot; &amp; UDP</p></body></timedtext>'),
      expected,
    );
    assert.deepEqual(
      parseCaptions('<transcript><text start="0" dur="1.5">Xin chào</text><text start="5" dur="1">các bạn</text><text start="31" dur="1">Hôm nay học &amp;quot;TCP&amp;quot; &amp;amp; UDP</text></transcript>'),
      expected,
    );
    assert.deepEqual(parseCaptions(""), []);
  });

  test("đọc dữ liệu nhúng trong trang xem video, thời gian dạng giờ:phút:giây", () => {
    const player = playerFromHtml('<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"a } \\" {"}};var x = {};</script>');
    assert.equal(player?.videoDetails?.title, 'a } " {');
    assert.equal(playerFromHtml("<html></html>"), null);
    assert.deepEqual([0, 65, 3725].map(formatTime), ["0:00", "1:05", "1:02:05"]);
  });
});

/* ---------- Trang web ---------- */

const page = (title: string, body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><nav>Trang chủ Đăng nhập</nav>` +
  `<article><h1>${title}</h1>${body}</article><footer>Bản quyền</footer><script>alert(1)</script></body></html>`;

test("trang web: chỉ lấy bài viết, giữ bảng; đọc đúng bộ mã chữ", async () => {
  const table = "<table><tr><th>Tầng</th><th>Ví dụ</th></tr><tr><td>Giao vận</td><td>TCP</td></tr></table>";
  const article = await extractArticleInWorker(page("Giao thức TCP", `<p>${LONG}</p><p>${LONG}</p>${table}`));
  assert.equal(article?.title, "Giao thức TCP");
  assert.match(article!.text, /bắt tay ba bước/);
  assert.match(article!.text, /Giao vận\s+TCP/);
  assert.doesNotMatch(article!.text, /Đăng nhập|Bản quyền|alert/);
  const code = await extractArticleInWorker(page("Code", `<p>${LONG}</p><p>${LONG}</p><pre><code>const <span><button>createServer</button></span> = 1;</code></pre>`));
  assert.match(code!.text, /const createServer = 1;/);
  assert.equal((await extractArticleInWorker("<title>Ngắn</title><p>Chỉ một câu ngắn.</p>"))?.text, "Chỉ một câu ngắn.");
  // "Tiếng Việt" theo bảng mã windows-1258: ê + dấu sắc, ê + dấu nặng.
  const old = Buffer.from([0x54, 0x69, 0xea, 0xec, 0x6e, 0x67, 0x20, 0x56, 0x69, 0xea, 0xf2, 0x74]);
  assert.equal(decodeHtml(old, "text/html; charset=windows-1258").normalize("NFC"), "Tiếng Việt");
});

test("trang web lồng thẻ quá sâu bị dừng đúng giờ, server vẫn chạy", async () => {
  let ticks = 0;
  const timer = setInterval(() => ticks++, 20);
  const result = await extractArticleInWorker(`<html><body>${"<div>".repeat(2000)}x</body></html>`, 600);
  clearInterval(timer);
  assert.equal(result, null);
  assert.ok(ticks > 10, `event loop bị treo (${ticks})`);
});

/* ---------- API /notes/import-url ---------- */

describe("Nhập từ link", () => {
  const original = network.send;
  let requests: string[] = [];
  type Reply = { status?: number; type?: string; location?: string; body?: string };
  /** Thay mạng thật bằng các câu trả lời cho trước. */
  const web = (replies: Record<string, Reply>) => {
    network.send = async (url) => {
      requests.push(url.href);
      const key = Object.keys(replies).find((k) => url.href.startsWith(k));
      const { status = 200, type = "text/html; charset=utf-8", location, body = "" } = (key && replies[key]) || { status: 404 };
      return { status, headers: { "content-type": type, ...(location && { location }) }, body: Buffer.from(body) };
    };
  };
  afterEach(() => {
    network.send = original;
    requests = [];
  });
  const post = (body: object) => api.post(`${V}/notes/import-url`).set(auth).send({ subjectId, ...body });
  const run = async (body: object) => {
    const res = await post(body);
    assert.equal(res.status, 202, JSON.stringify(res.body));
    return finish(res.body.data.id);
  };

  test("trang web: theo chuyển hướng, ghi nguồn vào ghi chú", async () => {
    web({
      "https://bai.vn/cu": { status: 301, location: "/moi?a=1&b=2" },
      "https://bai.vn/moi": { body: page('TCP "căn bản"', `<p>${LONG}</p><p>${LONG}</p>`) },
    });
    const job = await run({ url: "bai.vn/cu" });
    assert.equal(job.status, "done", JSON.stringify(job.error));
    assert.equal(job.fileName, 'TCP "căn bản"');
    const note = await getNote(job.noteId);
    assert.match(note.content, /🌐 Ý chính rút ra từ trang web "TCP &quot;căn bản&quot;"<\/h2><p>Nguồn: <a href="https:\/\/bai.vn\/moi\?a=1&amp;b=2"/);
    assert.deepEqual(note.source, { kind: "web", name: 'TCP "căn bản"', url: "https://bai.vn/moi?a=1&b=2" });
    assert.equal(note.fromPdf, true);
    // Lưu lại ghi chú (qua bộ lọc HTML) thì link nguồn vẫn còn.
    const saved = await api.put(`${V}/notes/${note.id}`).set(auth).send({ title: note.title, content: note.content, subjectId });
    assert.match(saved.body.data.content, /href="https:\/\/bai.vn\/moi/);
    assert.equal(saved.body.data.source.kind, "web");
  });

  test("bài rất dài được chia nhiều phần; mode=extract chỉ trả nội dung", async () => {
    web({ "https://dai.vn/": { body: page("Bài dài", `<p>${LONG}</p>`.repeat(90)) } });
    const job = await run({ url: "https://dai.vn/", mode: "extract", subjectId: undefined });
    assert.equal(job.status, "done", JSON.stringify(job.error));
    assert.equal(job.noteId, null);
    assert.match(job.content, /<h3>Phần 2<\/h3>/);
  });

  test("video YouTube: lấy phụ đề tiếng Việt, ghi mốc thời gian", async () => {
    const id = "abcDEF_-123";
    const events = Array.from({ length: 200 }, (_, i) => ({ tStartMs: i * 30000, segs: [{ utf8: LONG }] }));
    web({
      "https://www.youtube.com/youtubei/v1/player": {
        type: "application/json",
        body: JSON.stringify({
          videoDetails: { title: "Bài 1: TCP" },
          playabilityStatus: { status: "OK" },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [
                { baseUrl: "https://www.youtube.com/api/timedtext?lang=en&fmt=srv3", languageCode: "en" },
                { baseUrl: "https://www.youtube.com/api/timedtext?lang=vi&fmt=srv3", languageCode: "vi" },
              ],
            },
          },
        }),
      },
      "https://www.youtube.com/api/timedtext?lang=vi&fmt=json3": { type: "application/json", body: JSON.stringify({ events }) },
    });
    const job = await run({ url: `https://youtu.be/${id}?si=abc`, title: "Ghi chú video" });
    assert.equal(job.status, "done", JSON.stringify(job.error));
    const note = await getNote(job.noteId);
    assert.equal(note.title, "Ghi chú video");
    assert.match(note.content, /🎬 Ý chính rút ra từ video YouTube "Bài 1: TCP"<\/h2>/);
    assert.match(note.content, /<h3>Phần 1 \(phút 0:00–\d+:\d\d\)<\/h3>/);
    assert.equal(note.source.url, `https://www.youtube.com/watch?v=${id}`);
  });

  test("video YouTube: thử trang xem video khi cách đầu không được; báo rõ lý do không đọc được", async () => {
    const url = "https://www.youtube.com/watch?v=abcDEF_-123";
    const player = (extra: object) => ({ body: `<script>var ytInitialPlayerResponse = ${JSON.stringify(extra)};</script>` });
    const tracks = { captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: "/api/timedtext?lang=vi", languageCode: "vi", kind: "asr" }] } } };
    web({
      "https://www.youtube.com/youtubei": { status: 400 },
      "https://www.youtube.com/watch": player({ videoDetails: { title: "Dự phòng" }, ...tracks }),
      "https://www.youtube.com/api/timedtext": { body: `<transcript><text start="0" dur="1">${LONG}</text></transcript>` },
    });
    const ok = await run({ url });
    assert.equal(ok.status, "done", JSON.stringify(ok.error));
    assert.equal(ok.fileName, "Dự phòng");

    for (const [status, code] of [["OK", "YOUTUBE_NO_CAPTIONS"], ["LOGIN_REQUIRED", "YOUTUBE_BLOCKED"], ["ERROR", "YOUTUBE_UNAVAILABLE"]]) {
      web({ "https://www.youtube.com/": player({ playabilityStatus: { status } }) });
      assert.equal((await run({ url })).error?.code, code);
      resetAiRateLimit();
    }
    // Trang xem video bị chuyển sang trang xác minh: vẫn báo theo lý do mà cách đầu cho biết.
    web({
      "https://www.youtube.com/youtubei": { body: JSON.stringify({ playabilityStatus: { status: "LOGIN_REQUIRED" } }) },
      "https://www.youtube.com/watch": { status: 302, location: "ftp://x.vn/" },
    });
    assert.equal((await run({ url })).error?.code, "YOUTUBE_BLOCKED");
    web({ "https://www.youtube.com/": { status: 429 } });
    assert.equal((await run({ url })).error?.code, "YOUTUBE_BLOCKED");
    resetAiRateLimit();
    // Địa chỉ phụ đề không thuộc YouTube thì không gọi tới.
    requests = [];
    tracks.captions.playerCaptionsTracklistRenderer.captionTracks[0].baseUrl = "https://evil.vn/x";
    web({ "https://www.youtube.com/": player(tracks) });
    assert.equal((await run({ url })).error?.code, "YOUTUBE_NO_CAPTIONS");
    assert.ok(requests.every((r) => r.startsWith("https://www.youtube.com/")));
  });

  test("lỗi của trang web được báo rõ", async () => {
    const cases: [Reply, string][] = [
      [{ status: 403 }, "URL_FORBIDDEN"],
      [{ status: 404 }, "URL_UNREACHABLE"],
      [{ status: 500 }, "URL_UNREACHABLE"],
      [{ type: "application/pdf", body: "%PDF-" }, "URL_NOT_A_PAGE"],
      [{ body: '<div id="root"></div>' }, "WEB_NO_TEXT"],
      [{ status: 302, location: "http://127.0.0.1:27017/" }, "URL_UNREACHABLE"],
      [{ status: 302, location: "https://loi.vn/" }, "URL_UNREACHABLE"],
    ];
    for (const [reply, code] of cases) {
      resetAiRateLimit();
      web({ "https://loi.vn/": reply });
      const job = await run({ url: "https://loi.vn/" });
      assert.equal(job.status, "failed");
      assert.equal(job.error.code, code, JSON.stringify(reply));
    }
    assert.ok(requests.every((r) => r === "https://loi.vn/"));
  });

  test("link sai, link kênh YouTube, thiếu môn học trả 400; chưa đăng nhập trả 401", async () => {
    for (const url of [undefined, 5, "abc", "http://localhost:4000", "https://www.youtube.com/@kenh"]) {
      resetAiRateLimit();
      const res = await post({ url });
      assert.equal(res.status, 400);
      assert.ok(res.body.error.details.url, String(url));
    }
    const noSubject = await post({ url: "https://a.vn/", subjectId: undefined });
    assert.deepEqual(Object.keys(noSubject.body.error.details), ["subjectId"]);
    assert.equal((await api.post(`${V}/notes/import-url`).send({ url: "https://a.vn/" })).status, 401);
  });
});
