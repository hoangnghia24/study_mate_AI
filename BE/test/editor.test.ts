/** Test trình soạn thảo mới: ghi chú HTML (lọc thẻ nguy hiểm, giới hạn theo chữ), AI nhận chữ thuần, chèn ảnh. */
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { ollama, setup } from "./helpers.js";

// Import mã nguồn sau setup() để config đọc đúng địa chỉ Ollama giả.
const ctx = await setup();
const { IMAGE_DIR } = await import("../src/routes/files.js");
const { resetAiRateLimit } = await import("../src/utils/rateLimit.js");
const { cleanNoteHtml, noteText } = await import("../src/utils/noteContent.js");
const api = request(ctx.app);
const V = "/api/v1";
const uploaded: string[] = [];
after(async () => {
  await Promise.all(uploaded.map((name) => rm(join(IMAGE_DIR, name), { force: true })));
  await ctx.teardown();
});
beforeEach(() => {
  resetAiRateLimit();
  ollama.mode = "ok";
});

const reg = await api.post(`${V}/auth/register`).send({ name: "Lan", email: "lan@editor.vn", password: "meo-an-ca-7" });
const auth = { Authorization: `Bearer ${reg.body.data.token}` };
const subjectId = (await api.post(`${V}/subjects`).set(auth).send({ name: "Mạng" })).body.data.id;

const richHtml =
  '<h2>Mô hình TCP/IP</h2><p><span style="color: #a3323a; font-size: 20px; font-family: Georgia, serif">Bốn tầng</span> gồm ứng dụng, giao vận, internet và truy cập mạng.</p>' +
  '<table><tbody><tr><th><p>Tầng</p></th><th><p>Giao thức</p></th></tr><tr><td><p>Ứng dụng</p></td><td><p>HTTP</p></td></tr></tbody></table>' +
  '<img src="/files/abc.png" width="300"><p onclick="alert(1)">Kết thúc<script>alert(1)</script></p><img src="javascript:alert(1)">';

describe("Ghi chú HTML", () => {
  test("giữ định dạng, bảng, ảnh; bỏ script, onclick, đường dẫn javascript:", async () => {
    const res = await api.post(`${V}/notes`).set(auth).send({ title: "TCP/IP", content: richHtml, subjectId });
    assert.equal(res.status, 201);
    const html: string = res.body.data.content;
    assert.match(html, /<h2>Mô hình TCP\/IP<\/h2>/);
    assert.match(html, /color:#a3323a/);
    assert.match(html, /font-size:20px/);
    assert.match(html, /font-family:Georgia, serif/);
    assert.match(html, /<table>.*<th>.*Giao thức.*<\/table>/s);
    assert.match(html, /<img src="\/files\/abc.png" width="300" \/>/);
    assert.doesNotMatch(html, /script|onclick|javascript:/);
  });

  test("ghi chú chữ thường cũ vẫn lưu nguyên văn", async () => {
    const res = await api.post(`${V}/notes`).set(auth).send({ title: "Cũ", content: "a < b & c\n- ý 1", subjectId });
    assert.equal(res.body.data.content, "a < b & c\n- ý 1");
  });

  test("giới hạn 20.000 ký tự tính trên chữ, không tính thẻ HTML", async () => {
    const styled = `<p><span style="color: #a3323a">${"x".repeat(100)}</span></p>`.repeat(150); // 15.000 chữ, ~45.000 ký tự HTML
    assert.equal((await api.post(`${V}/notes`).set(auth).send({ title: "Dài", content: styled, subjectId })).status, 201);
    const tooLong = `<p>${"x".repeat(20001)}</p>`;
    assert.equal((await api.post(`${V}/notes`).set(auth).send({ title: "Quá dài", content: tooLong, subjectId })).status, 400);
    assert.equal((await api.post(`${V}/notes`).set(auth).send({ title: "Rỗng", content: "<p></p>", subjectId })).status, 400);
  });

  test("AI nhận chữ thuần (bảng thành chữ), không nhận thẻ HTML", async () => {
    const note = (await api.post(`${V}/notes`).set(auth).send({ title: "AI", content: richHtml, subjectId })).body.data;
    const res = await api.post(`${V}/notes/${note.id}/summary`).set(auth);
    assert.equal(res.status, 200);
    const sent = ollama.calls.at(-1)!.content;
    assert.match(sent, /Bốn tầng gồm ứng dụng/);
    assert.match(sent, /Ứng dụng\s+HTTP/);
    assert.doesNotMatch(sent, /<p>|<span|style=/);
  });

  test("noteText giữ nguyên ghi chú chữ thường; cleanNoteHtml bỏ style lạ", () => {
    assert.equal(noteText("Dòng 1\nDòng 2"), "Dòng 1\nDòng 2");
    assert.equal(cleanNoteHtml('<p style="position: fixed; color: red">x</p>'), '<p style="color:red">x</p>');
  });
});

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

describe("Chèn hình ảnh", () => {
  test("tải ảnh PNG lên rồi xem được không cần đăng nhập", async () => {
    const res = await api.post(`${V}/files/images`).set(auth).attach("file", png, { filename: "a.png", contentType: "image/png" });
    assert.equal(res.status, 201);
    assert.match(res.body.data.url, /^\/files\/[0-9a-f-]+\.png$/);
    uploaded.push(res.body.data.url.split("/").pop());
    const file = await api.get(`${V}${res.body.data.url}`);
    assert.equal(file.status, 200);
    assert.equal(file.headers["content-type"], "image/png");
  });

  test("cần đăng nhập, chỉ nhận ảnh thật, tối đa 5 MB", async () => {
    assert.equal((await api.post(`${V}/files/images`).attach("file", png, "a.png")).status, 401);
    const fake = await api.post(`${V}/files/images`).set(auth).attach("file", Buffer.from("<svg onload=alert(1)>"), { filename: "x.png", contentType: "image/png" });
    assert.equal(fake.status, 400);
    const big = await api.post(`${V}/files/images`).set(auth).attach("file", Buffer.concat([png, Buffer.alloc(6 * 1024 * 1024)]), "big.png");
    assert.equal(big.status, 400);
    assert.match(big.body.error.message, /ảnh tối đa 5 MB/);
    assert.equal((await api.get(`${V}/files/khong-co.png`)).status, 404);
  });
});
