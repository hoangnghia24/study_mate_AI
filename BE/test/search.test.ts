import assert from "node:assert/strict";
import { test } from "node:test";
import { accentInsensitiveRegex } from "../src/utils/search.js";

test("tìm không dấu khớp chữ có dấu, không phân biệt hoa thường", () => {
  const re = accentInsensitiveRegex("mang may tinh");
  assert.ok(re.test("Bài 1: MẠNG MÁY TÍNH cơ bản"));
  assert.ok(accentInsensitiveRegex("dien toan").test("Điện toán đám mây"));
  assert.ok(!re.test("mạng nơ-ron"));
});

test("ký tự đặc biệt của regex được escape", () => {
  assert.ok(accentInsensitiveRegex("c++ (1)").test("Ngôn ngữ C++ (1)"));
});
