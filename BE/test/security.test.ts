/** Bảo mật đăng nhập khi chưa cấu hình SMTP: mật khẩu, phiên đăng nhập, xác thực hai bước, chống dò mật khẩu. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import jwt from "jsonwebtoken";
import request from "supertest";
import { setup } from "./helpers.js";

const ctx = await setup();
const { Session } = await import("../src/models/Session.js");
const { User } = await import("../src/models/User.js");
const { hashPassword } = await import("../src/utils/auth.js");
const { getJwtSecret } = await import("../src/utils/jwtSecret.js");
const { passwordProblem } = await import("../src/utils/passwordPolicy.js");
const { resetLoginLimit } = await import("../src/utils/rateLimit.js");
const { matchTotp, totpCode } = await import("../src/utils/totp.js");

const api = request(ctx.app);
const V = "/api/v1";
const PASSWORD = "meo-an-ca-7";
after(() => ctx.teardown());
beforeEach(() => resetLoginLimit());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const step = () => Math.floor(Date.now() / 30_000);
const me = (token: string) => api.get(`${V}/auth/me`).set(bearer(token));
const login = (email: string, password = PASSWORD, ip = "203.0.113.1", agent = "test") =>
  api.post(`${V}/auth/login`).set("X-Forwarded-For", ip).set("User-Agent", agent).send({ email, password });
async function register(email: string, name = "Hà") {
  const res = await api.post(`${V}/auth/register`).send({ name, email, password: PASSWORD });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data as { token: string; user: { id: string } };
}

describe("Chính sách mật khẩu", () => {
  test("chặn mật khẩu ngắn, phổ biến, liền nhau, trùng tên hoặc email, quá 72 byte", () => {
    const owner = { name: "Nguyễn Văn An", email: "an.nguyen@test.vn" };
    for (const bad of [
      undefined, 12345678, "abc", "12345678", "87654321", "aaaaaaaa", "password", "Password1", "matkhau2026", "Mật khẩu 123", "Admin@123",
      "nguyenvanan", "NguyenVanAn99", "an.nguyen@test.vn", "an.nguyen1", "x".repeat(40) + "ế".repeat(20),
    ]) assert.ok(passwordProblem(bad, owner), String(bad));
    for (const good of [PASSWORD, "trời hôm nay đẹp", "kP9xQ2vL", "nguyenvanan-thich-meo-den"]) assert.equal(passwordProblem(good, owner), null, good);
  });

  test("áp dụng khi đăng ký, đổi và đặt lại mật khẩu", async () => {
    const res = await api.post(`${V}/auth/register`).send({ name: "A", email: "yeu@sec.vn", password: "matkhau123" });
    assert.match(res.body.error.details.password, /phổ biến/);
    const { token } = await register("doi@sec.vn");
    const change = await api.post(`${V}/auth/change-password`).set(bearer(token)).send({ currentPassword: PASSWORD, newPassword: "12345678" });
    assert.match(change.body.error.details.newPassword, /phổ biến/);
  });

  test("tài khoản cũ có mật khẩu yếu vẫn đăng nhập được nhưng bị nhắc; đổi xong thì hết nhắc", async () => {
    await User.create({ name: "Cũ", email: "cu@sec.vn", passwordHash: await hashPassword("123456") });
    const old = (await login("cu@sec.vn", "123456")).body.data;
    assert.equal(old.user.weakPassword, true);
    const res = await api.post(`${V}/auth/change-password`).set(bearer(old.token)).send({ currentPassword: "123456", newPassword: PASSWORD });
    assert.equal(res.body.data.user.weakPassword, false);
    assert.equal((await login("cu@sec.vn")).body.data.user.weakPassword, false);
  });
});

describe("Đăng ký", () => {
  test("hai request cùng email một lúc: một tài khoản, cái còn lại trả 400", async () => {
    const send = () => api.post(`${V}/auth/register`).send({ name: "Đua", email: "dua@sec.vn", password: PASSWORD });
    const statuses = (await Promise.all([send(), send(), send()])).map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 400, 400]);
    assert.equal(await User.countDocuments({ email: "dua@sec.vn" }), 1);
  });

  test("một địa chỉ IP đăng ký hàng loạt thì bị chặn, đăng nhập từ đó vẫn được", async () => {
    await register("co-san@sec.vn");
    await User.create({ name: "Có", email: "chiem@sec.vn", passwordHash: "x" });
    const send = (i: number) => api.post(`${V}/auth/register`).set("X-Forwarded-For", "203.0.113.9").send({ name: "Bot", email: i < 5 ? "chiem@sec.vn" : `bot${i}@sec.vn`, password: PASSWORD });
    for (let i = 0; i < 50; i++) assert.equal((await send(i)).status, i < 5 ? 400 : 201);
    assert.equal((await send(50)).body.error.code, "TOO_MANY_LOGINS");
    assert.equal((await login("co-san@sec.vn", PASSWORD, "203.0.113.9")).status, 200);
  });
});

describe("Chống dò mật khẩu", () => {
  test("đổi IP liên tục vẫn bị chặn sau 20 lần sai trên một tài khoản", async () => {
    await register("dich@sec.vn");
    for (let i = 0; i < 20; i++) assert.equal((await login("dich@sec.vn", "sai", `198.51.100.${i}`)).status, 401);
    assert.equal((await login("dich@sec.vn", "sai", "198.51.100.99")).status, 429);
  });
});

describe("Phiên đăng nhập", () => {
  test("đăng xuất thì token hết hiệu lực ngay trên máy chủ", async () => {
    const { token } = await register("ra@sec.vn");
    assert.equal((await api.post(`${V}/auth/logout`).set(bearer(token))).status, 204);
    assert.equal((await me(token)).status, 401);
  });

  test("xem thiết bị, đăng xuất một thiết bị hoặc mọi thiết bị khác; không đụng được phiên của người khác", async () => {
    const first = (await register("nhieu@sec.vn")).token;
    const second = (await login("nhieu@sec.vn", PASSWORD, "203.0.113.5", "Điện thoại".normalize("NFD").replace(/[^ -~]/g, ""))).body.data.token;
    const third = (await login("nhieu@sec.vn")).body.data.token;
    const other = (await register("khac@sec.vn")).token;

    const list = (await api.get(`${V}/auth/sessions`).set(bearer(first))).body.data;
    assert.equal(list.length, 3);
    assert.equal(list.filter((s: { current: boolean }) => s.current).length, 1);
    const phone = list.find((s: { ip: string }) => s.ip === "203.0.113.5");
    assert.equal((await api.delete(`${V}/auth/sessions/${phone.id}`).set(bearer(other))).status, 404);
    assert.equal((await me(second)).status, 200);
    assert.equal((await api.delete(`${V}/auth/sessions/${phone.id}`).set(bearer(first))).status, 204);
    assert.equal((await me(second)).status, 401);
    assert.equal((await api.delete(`${V}/auth/sessions`).set(bearer(first))).status, 204);
    assert.equal((await me(third)).status, 401);
    assert.equal((await me(first)).status, 200);
    assert.equal((await me(other)).status, 200);
  });

  test("token kiểu cũ (không gắn phiên), token không ký và token ký bằng khóa mẫu đều bị từ chối", async () => {
    const { user } = await register("gia@sec.vn");
    const sid = String((await Session.findOne({ user: user.id }))!._id);
    const old = jwt.sign({ sub: user.id, role: "admin", ver: 0 }, process.env.JWT_SECRET!);
    const forged = jwt.sign({ sub: user.id, sid, ver: 0 }, "doi-chuoi-nay-thanh-chuoi-bi-mat");
    const unsigned = jwt.sign({ sub: user.id, sid, ver: 0 }, "", { algorithm: "none" });
    for (const token of [old, forged, unsigned]) assert.equal((await me(token)).status, 401);
  });
});

describe("Xác thực hai bước", () => {
  test("TOTP khớp bộ mẫu của RFC 6238", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // "12345678901234567890"
    for (const [time, code] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]] as const) {
      assert.equal(totpCode(secret, Math.floor(time / 30)), code);
    }
    assert.equal(matchTotp(secret, totpCode(secret, step() - 3)), null);
  });

  async function enable(email: string) {
    const { token, user } = await register(email);
    const auth = bearer(token);
    const post = (path: string, body: object) => api.post(`${V}/auth${path}`).set(auth).send(body);
    assert.equal((await post("/2fa/setup", { password: "sai" })).status, 400);
    const { secret, uri } = (await post("/2fa/setup", { password: PASSWORD })).body.data;
    assert.ok(uri.startsWith("otpauth://totp/StudyMate%20AI%3A") && uri.includes(secret));
    assert.equal((await login(email)).body.data.user.twoFactor, false); // chưa xác nhận thì chưa bật
    assert.equal((await post("/2fa/enable", { code: "abc" })).status, 400);
    const usedStep = step();
    const res = await post("/2fa/enable", { code: totpCode(secret, usedStep) });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.user.twoFactor, true);
    return { id: user.id, token, secret, recoveryCodes: res.body.data.recoveryCodes as string[], usedStep, post };
  }
  const second = (challenge: unknown, code: unknown) => api.post(`${V}/auth/login/2fa`).send({ challenge, code });

  test("đăng nhập cần thêm mã; mỗi mã dùng một lần; mã khôi phục dùng một lần", async () => {
    const { id, secret, recoveryCodes, usedStep } = await enable("hai@sec.vn");
    const saved = JSON.stringify(await User.findById(id).lean());
    assert.equal(recoveryCodes.length, 10);
    assert.ok(recoveryCodes.every((code) => /^[A-Z2-7]{5}-[A-Z2-7]{5}$/.test(code) && !saved.includes(code)));

    const first = (await login("hai@sec.vn")).body.data;
    assert.equal(first.twoFactor, true);
    assert.equal(first.token, undefined);
    assert.equal((await me(first.challenge)).status, 401); // challenge không phải token đăng nhập
    assert.equal((await second(first.challenge, "000000")).status, 400);
    // Tính từ bước đã dùng lúc bật, không từ giờ hiện tại: test có thể chạy ngang mốc 30 giây.
    const code = totpCode(secret, usedStep + 1);
    assert.equal((await second(first.challenge, totpCode(secret, usedStep))).status, 400);
    const ok = await second(first.challenge, code);
    assert.equal((await me(ok.body.data.token)).status, 200);
    assert.equal((await second(first.challenge, code)).status, 400);
    assert.equal((await second(ok.body.data.token, totpCode(secret, step() + 1))).body.error.code, "CHALLENGE_EXPIRED");

    const both = await Promise.all([second(first.challenge, recoveryCodes[0]), second(first.challenge, recoveryCodes[0])]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);
    assert.equal((await second(first.challenge, recoveryCodes[1].toLowerCase().replace("-", ""))).status, 200);
  });

  test("dò mã bị chặn sau 5 lần từ một IP, 10 lần từ mọi IP", async () => {
    await enable("do@sec.vn");
    const { challenge } = (await login("do@sec.vn")).body.data;
    const guess = (i: number, ip: string) => api.post(`${V}/auth/login/2fa`).set("X-Forwarded-For", ip).send({ challenge, code: String(i).padStart(6, "0") });
    for (let i = 0; i < 5; i++) assert.equal((await guess(i, "198.51.100.1")).status, 400);
    assert.equal((await guess(5, "198.51.100.1")).status, 429);
    for (let i = 5; i < 10; i++) assert.equal((await guess(i, "198.51.100.2")).status, 400);
    assert.equal((await guess(10, "198.51.100.3")).status, 429);
  });

  test("đặt lại mật khẩu bằng link vẫn phải nhập mã; đổi mật khẩu làm challenge cũ mất hiệu lực", async () => {
    const { id, secret } = await enable("link@sec.vn");
    const before = (await login("link@sec.vn")).body.data.challenge;
    const { createResetLink } = await import("../src/utils/auth.js");
    const link = await createResetLink((await User.findById(id))!, 1);
    const res = await api.post(`${V}/auth/reset-password`).send({ token: new URL(link).searchParams.get("token"), password: "ca-loi-nguoc-2" });
    assert.equal(res.body.data.token, undefined);
    assert.equal((await second(before, totpCode(secret, step() + 1))).body.error.code, "CHALLENGE_EXPIRED");
    assert.equal((await second(res.body.data.challenge, totpCode(secret, step() + 1))).status, 200);
  });

  test("tắt cần mật khẩu và mã; quản trị viên tắt giúp được nhưng không bật thay được", async () => {
    const { id, secret, post, recoveryCodes } = await enable("tat@sec.vn");
    assert.equal((await post("/2fa/setup", { password: PASSWORD })).status, 409);
    assert.ok((await post("/2fa/disable", { password: PASSWORD, code: "1" })).body.error.details.code);
    assert.ok((await post("/2fa/disable", { password: "sai", code: totpCode(secret, step()) })).body.error.details.password);
    assert.equal((await post("/2fa/disable", { password: PASSWORD, code: recoveryCodes[0] })).body.data.twoFactor, false);
    assert.ok((await login("tat@sec.vn")).body.data.token);

    await User.updateOne({ _id: id }, { totpSecret: secret });
    await User.create({ name: "QT", email: "qt@sec.vn", passwordHash: await hashPassword(PASSWORD), role: "admin" });
    const admin = bearer((await login("qt@sec.vn")).body.data.token);
    const patch = (body: object) => api.patch(`${V}/admin/users/${id}`).set(admin).send(body);
    assert.equal((await patch({ twoFactor: true })).status, 400);
    assert.equal((await patch({ twoFactor: false })).body.data.twoFactor, false);
    assert.ok((await login("tat@sec.vn")).body.data.token);
  });
});

describe("Khóa ký token và header", () => {
  test("để nguyên khóa mẫu thì máy chủ tự tạo khóa riêng và dùng lại ở lần sau; production thì báo lỗi", () => {
    const dir = mkdtempSync(join(tmpdir(), "studymate-"));
    try {
      const file = join(dir, "secret");
      const secret = getJwtSecret({ JWT_SECRET: "doi-chuoi-nay-thanh-chuoi-bi-mat" }, file);
      assert.ok(secret.length >= 32);
      assert.equal(getJwtSecret({}, file), secret);
      assert.equal(getJwtSecret({ JWT_SECRET: "x".repeat(40) }, file), "x".repeat(40));
      assert.throws(() => getJwtSecret({ NODE_ENV: "production" }, file));
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("có header bảo mật, không lộ công nghệ máy chủ", async () => {
    const res = await api.get(`${V}/health`);
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["x-powered-by"], undefined);
    assert.equal((await login("khong-co@sec.vn")).headers["cache-control"], "no-store");
  });
});
