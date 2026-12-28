/** Đăng ký khi có SMTP: phải nhập mã gửi qua email thì tài khoản mới được tạo. */
import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { setup } from "./helpers.js";
import { startSmtp } from "./smtp.js";

const smtp = await startSmtp();
process.env.SMTP_URL = smtp.url;
const ctx = await setup();
const { PendingSignup } = await import("../src/models/PendingSignup.js");
const { User } = await import("../src/models/User.js");
const { resetLoginLimit } = await import("../src/utils/rateLimit.js");

const api = request(ctx.app);
const V = "/api/v1";
after(async () => {
  await ctx.teardown();
  smtp.close();
});
beforeEach(() => {
  resetLoginLimit();
  smtp.inbox.length = 0;
  smtp.state.accept = true;
});

const register = (email: string, password = "meo-an-ca-7", name = "Hà") => api.post(`${V}/auth/register`).send({ name, email, password });
const verify = (signupId: unknown, code: unknown) => api.post(`${V}/auth/register/verify`).send({ signupId, code });
const login = (email: string, password = "meo-an-ca-7") => api.post(`${V}/auth/login`).send({ email, password });
const lastCode = () => smtp.inbox.at(-1)!.text.match(/\b\d{6}\b/)![0];
const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

describe("Xác minh email khi đăng ký", () => {
  test("chưa nhập mã thì chưa có tài khoản; nhập đúng thì tạo và đăng nhập luôn", async () => {
    const res = await register("Moi@mail.vn", undefined, "Tên http://lua-dao.example");
    assert.equal(res.status, 202);
    assert.equal(res.body.data.token, undefined);
    assert.equal(await User.countDocuments({ email: "moi@mail.vn" }), 0);
    assert.equal((await login("moi@mail.vn")).status, 401);
    assert.equal(smtp.inbox[0].to, "moi@mail.vn");
    assert.ok(!smtp.inbox[0].text.includes("lua-dao"));

    const { signupId } = res.body.data;
    assert.ok((await verify(signupId, wrong(lastCode()))).body.error.details.code);
    const done = await verify(signupId, ` ${lastCode()} `);
    assert.equal(done.status, 201, JSON.stringify(done.body));
    assert.equal(done.body.data.user.email, "moi@mail.vn");
    assert.equal((await api.get(`${V}/auth/me`).set("Authorization", `Bearer ${done.body.data.token}`)).status, 200);
    assert.equal((await verify(signupId, lastCode())).status, 400);
    assert.equal((await login("moi@mail.vn")).status, 200);
  });

  test("email đã đăng ký: câu trả lời giống hệt, chủ email nhận thư báo, không có mã", async () => {
    const fresh = await register("chua-co@mail.vn");
    const taken = await register("moi@mail.vn", "mat-khau-ke-xau");
    assert.equal(taken.status, fresh.status);
    assert.deepEqual(Object.keys(taken.body.data), Object.keys(fresh.body.data));
    assert.match(smtp.inbox.at(-1)!.text, /đã có tài khoản/);
    assert.doesNotMatch(smtp.inbox.at(-1)!.text, /\b\d{6}\b/);
    assert.equal((await login("moi@mail.vn", "mat-khau-ke-xau")).status, 401);
  });

  test("sai 5 lần hoặc hết hạn thì mã mất hiệu lực, gửi lại thì có mã mới", async () => {
    const { signupId } = (await register("sai@mail.vn")).body.data;
    const code = lastCode();
    const tries = await Promise.all(Array.from({ length: 8 }, () => verify(signupId, wrong(code))));
    assert.equal(tries.filter((r) => r.body.error.code === "VALIDATION_ERROR").length, 5);
    assert.equal((await verify(signupId, code)).body.error.code, "SIGNUP_CODE_EXPIRED");

    const again = (await register("sai@mail.vn")).body.data.signupId;
    await PendingSignup.updateOne({ _id: again }, { expiresAt: new Date(Date.now() - 1000) });
    assert.equal((await verify(again, lastCode())).body.error.code, "SIGNUP_CODE_EXPIRED");
    const last = (await register("sai@mail.vn")).body.data.signupId;
    assert.equal((await verify(last, lastCode())).status, 201);
  });

  test("người khác đăng ký chen vào cùng email không thay được mật khẩu", async () => {
    const victim = (await register("chen@mail.vn", "mat-khau-that-1")).body.data.signupId;
    const victimCode = lastCode();
    await register("chen@mail.vn", "mat-khau-ke-xau");
    assert.equal((await verify(victim, victimCode)).status, 201);
    assert.equal((await login("chen@mail.vn", "mat-khau-that-1")).status, 200);
    assert.equal((await login("chen@mail.vn", "mat-khau-ke-xau")).status, 401);
  });

  test("không gửi được thư thì báo rõ; dữ liệu lạ không gây lỗi 500; giới hạn số thư mỗi email", async () => {
    smtp.state.accept = false;
    assert.equal((await register("hong@mail.vn")).body.error.code, "MAIL_FAILED");
    smtp.state.accept = true;
    for (const id of [undefined, { $ne: null }, "abc"]) assert.equal((await verify(id, { $ne: null })).status, 400);
    for (let i = 0; i < 4; i++) assert.equal((await register("hong@mail.vn")).status, 202);
    assert.equal((await register("hong@mail.vn")).status, 429);
  });
});
