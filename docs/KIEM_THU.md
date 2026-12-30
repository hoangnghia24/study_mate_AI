# Biên bản kiểm thử StudyMate AI

Ngày kiểm thử: 15/12/2026 (mục 1–6 dùng AI giả lập, mục 7 dùng model thật). Người kiểm thử: Claude, đóng vai tester độc lập.
Phạm vi: F1–F5 trong tài liệu đặc tả, phần nhập PDF và các nâng cấp thêm (trang Tổng quan,
tìm kiếm không dấu, toast, hủy chờ AI).

## Môi trường

| Thành phần | Cấu hình |
| --- | --- |
| Backend | Node.js 22, build `npm run build`, chạy `node dist/server.js` |
| Frontend | Next.js 16, build production `next build` + `next start` |
| Database | MongoDB 8 (Docker), dữ liệu mẫu từ `npm run seed` |
| AI | **Ollama giả lập** trả JSON đúng schema, trễ 0,3–2,5 giây mỗi lần gọi. Môi trường kiểm thử không tải được model thật, nên **chất lượng nội dung AI (mục 7.6) chưa được chấm** |
| Trình duyệt | Chromium (Playwright), màn hình 1280×900 và 375×812 |

## 1. Test tự động (`cd BE && npm test`)

41/41 test pass (sau khi chỉnh prompt ở mục 7.3: 43/43).

| Nhóm | Số test | Nội dung chính |
| --- | --- | --- |
| F1 Môn học | 4 | Tạo/sửa, tên trùng không phân biệt hoa thường, màu sai định dạng, 409 `SUBJECT_IN_USE` |
| F2 Ghi chú | 6 | Đúng hợp đồng JSON, thiếu tiêu đề trả 400 kèm details, đổi môn, lọc, phân trang `meta`, tìm không dấu, `limit` tối đa 50, sắp xếp `updatedAt` |
| F3–F5 AI và quiz | 5 | Ghi đè tóm tắt, 422 nội dung ngắn, thử lại 1 lần rồi 502, Ollama lỗi trả 503, quiz không lộ `correctKey`, chấm điểm chính xác, thiếu/trùng/sai key trả 400, làm lại thêm attempt, xóa ghi chú xóa quiz, thống kê |
| Nhập PDF | 4 | PDF 300 trang chia 6 phần + 1 lần gộp, PDF ngắn gọi AI 1 lần, file giả, thiếu file, PDF không có chữ, job không tồn tại |
| Rate limit | 1 | Lần gọi AI thứ 11 trong 1 phút trả 429 |
| Validator AI (AI-05) | 19 | 9 trường hợp quiz lỗi, 5 trường hợp tóm tắt lỗi, PDF |
| Tìm không dấu | 2 | Khớp chữ có dấu, escape ký tự đặc biệt |

## 2. Postman (`BE/postman/StudyMate.postman_collection.json`)

Chạy bằng Newman: 20 request, 15/15 assertion pass.

## 3. Kiểm thử giao diện (E2E)

Kịch bản 21 ca, chạy liên tiếp nhiều lần trên bản build production (FE-14).

| Mã | Ca kiểm thử | Kết quả |
| --- | --- | --- |
| TC01 | Trang Tổng quan hiển thị thống kê | Đạt |
| TC02 | Thêm môn học mới, có toast | Đạt |
| TC03 | Chặn tên môn trùng (khác hoa thường) | Đạt |
| TC04 | Form ghi chú báo lỗi từng trường khi để trống | Đạt |
| TC05 | Tạo ghi chú hợp lệ, chuyển sang trang chi tiết | Đạt |
| TC06 | Xóa môn đang có ghi chú bị chặn, báo đúng thông báo `SUBJECT_IN_USE` | Đạt |
| TC07 | Tóm tắt AI hiển thị 3–7 ý, tóm tắt lại được | Đạt |
| TC08 | Tạo quiz; nộp khi chưa chọn đủ thì cảnh báo "Bạn còn 5 câu chưa chọn" | Đạt |
| TC09 | Làm bài, nộp, xem điểm, đáp án đúng và giải thích 5 câu | Đạt |
| TC10 | Làm lại quiz; lịch sử hiển thị "2 lần làm" và điểm cao nhất | Đạt |
| TC11 | Tìm "qa dinh tuyen" (không dấu) ra ghi chú "QA Định tuyến"; lọc theo môn | Đạt |
| TC12 | Sửa ghi chú, có toast "Đã lưu thay đổi" | Đạt |
| TC13 | Bấm Hủy ở hộp thoại xóa thì ghi chú không bị xóa (FE-07) | Đạt |
| TC14 | Trang Tổng quan cập nhật lần làm quiz mới | Đạt |
| TC15 | Xóa ghi chú rồi xóa môn trống | Đạt |
| TC16 | Mở ghi chú không tồn tại hiển thị "Không tìm thấy dữ liệu." | Đạt |
| TC17 | 375 px không tràn ngang: Tổng quan, Ghi chú, Chi tiết, Tạo mới, Quiz | Đạt |
| TC18 | Không có lỗi JavaScript trên console | Đạt |

Kết quả: lần chạy 1, 2, 4, 5, 7 đạt 21/21. Lần 3 và 6 chạy ngay sau các lần trước nên vượt
giới hạn 10 lần gọi AI mỗi phút. Giao diện báo đúng "Bạn gọi AI quá nhiều. Hãy thử lại sau
1 phút." Đây là hành vi theo đặc tả (BE-11), không phải lỗi. Chạy lại sau 1 phút thì đạt 21/21.

## 4. Kiểm thử PDF nặng

| File | Kết quả |
| --- | --- |
| 800 trang chữ, 1,7 MB | Xong trong ~11 giây (AI giả lập). AI đọc 6 đoạn: trang 1–5, 134–138, …, 667–671. Server vẫn trả lời `/health` < 70 ms |
| 66 trang ảnh, 45 MB | Xong; RAM backend cao nhất 213 MB |
| 2 trang | 1 lần gọi AI, không gộp |
| PDF ảnh scan, PDF có mật khẩu | Báo `PDF_NO_TEXT`, `PDF_UNREADABLE` |
| File giả đuôi .pdf, file 111 MB | 400 "Chỉ hỗ trợ file PDF", 400 "File PDF tối đa 50 MB" |
| Gửi 11 file cùng lúc | 10 file vào hàng đợi chạy lần lượt, file thứ 11 nhận 429 `PDF_BUSY` |

## 5. Lỗi phát hiện và đã sửa trong lúc kiểm thử

- Trên màn hình 375 px, ô tìm kiếm bị ép hẹp cạnh ô chọn môn. Đã sửa: hai ô xếp thành hai
  dòng trên điện thoại.

## 6. Hạn chế còn lại

- Model thật đôi khi vẫn bịa một ý nhỏ trong tóm tắt (2/9 ghi chú ở mục 7). Giao diện đã ghi
  rõ "Nội dung AI cần được kiểm tra lại" theo mục 7.6.
- Ghi chú từ PDF dài là kết quả đọc mẫu 6 đoạn rải đều, không phải đọc từng trang. Tăng
  `PDF_MAX_PARTS` để đọc kỹ hơn (chậm hơn).
- "Hủy chờ" chỉ dừng chờ ở trình duyệt; nếu AI chạy xong ở máy chủ thì kết quả vẫn được lưu.
- Không có đăng nhập (đúng phạm vi v1), điểm số dùng chung cho cả ứng dụng.

## 7. Kiểm thử với model thật (AI-06, AI-07)

Chạy ngày 15/12/2026 trên laptop của nhóm, không dùng AI giả lập.

| Thành phần | Cấu hình |
| --- | --- |
| AI | Ollama 0.40.2 chạy trực tiếp trên Windows, model `qwen3.5:9b` (Q4_K_M, 9B), tắt "thinking" |
| Phần cứng | GPU NVIDIA RTX 4080 Laptop 12 GB, model nằm hết trong VRAM (5,6 GB) |
| Database | MongoDB 9 cài trên máy (không qua Docker) |
| Cách chạy | Gọi REST API thật (`node dist/server.js`), đo thời gian từng request; thêm 1 lượt bấm trên giao diện |

### 7.1 Bộ 10 ghi chú thử (AI-06)

Mỗi ghi chú gọi tóm tắt 1 lần và tạo quiz 1 lần. Chấm tay theo mục 7.6. Kết quả dưới đây là
**lượt 2, sau khi chỉnh prompt** (mục 7.3). Thời gian tính cả lần nạp model vào GPU ở N01.

| Mã | Ghi chú | Ngôn ngữ, độ dài | Tóm tắt | Quiz | Schema | Quiz đúng nội dung | Một đáp án đúng | Tóm tắt bám ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N01 | Mô hình OSI | Việt, ngắn (430 ký tự) | 15,6 s* | 15,6 s | Đạt | 5/5 | Đạt | Một ý bịa: "Tầng Phiên quản lý phiên làm việc" (ghi chú không mô tả tầng này) |
| N02 | Quản lý tiến trình | Việt, dài (1.730) | 2,6 s | 18,5 s | Đạt | 5/5 | Đạt | Đạt |
| N03 | Quang hợp | Việt, vừa (585) | 2,8 s | 16,0 s | Đạt | 5/5 | Đạt | Đạt |
| N04 | Cách mạng tháng Tám | Việt, vừa (640) | 2,9 s | 14,3 s | Đạt | 5/5 | Đạt | Một ý sai: "thắng lợi ... trong tuần đầu tháng 9" (đúng là 19–25/8) |
| N05 | Chuẩn hóa CSDL | Việt, dài (1.270) | 2,7 s | 20,3 s | Đạt | 5/5 | Đạt | Đạt |
| N06 | Newton's laws | Anh, ngắn (350) | 2,4 s | 16,2 s | Đạt | 5/5 | Đạt | Đạt |
| N07 | Hash tables | Anh, dài (1.720) | 3,0 s | 16,4 s | Đạt | 5/5 | Đạt | Đạt |
| N08 | Supply and demand | Anh, vừa (760) | 2,2 s | 14,7 s | Đạt | 5/5 | Đạt | Đạt |
| N09 | Git basics | Anh, vừa (830) | 2,2 s | 15,9 s | Đạt | 5/5 | Đạt | Đạt |
| N10 | "TCP tin cậy, UDP nhanh hơn..." | Việt, 48 ký tự | 422 `NOTE_CONTENT_TOO_SHORT` (đúng đặc tả, không gọi AI) | – | Đạt | – | – | – |

\* Lần gọi đầu tiên sau khi bật server phải nạp model vào GPU (~13 giây). Các lần sau chỉ 2–3 giây.

**So với ngưỡng mục 7.6:**

| Tiêu chí | Ngưỡng | Kết quả | Đánh giá |
| --- | --- | --- | --- |
| Đúng schema | 10/10 (bắt buộc) | 10/10 (9 ghi chú trả JSON hợp lệ ngay lần đầu, N10 bị chặn đúng 422) | Đạt |
| Quiz đúng nội dung | ≥ 4/5 câu mỗi quiz | 5/5 ở cả 9 quiz | Đạt |
| Chỉ một đáp án đúng | Không câu nào có 2 đáp án đúng | 45/45 câu đạt (lượt 1 có 1 câu lỗi, đã sửa) | Đạt |
| Tóm tắt không bịa | Bám sát ghi chú | 7/9 đạt, 2 ghi chú có 1 ý sai hoặc thêm (N01, N04) | Chấp nhận theo ghi chú mục 7.6, đã có cảnh báo trên giao diện |
| Thời gian | Trung bình < 60 s mỗi lần gọi | Tóm tắt TB 4,0 s (tối đa 15,6 s), quiz TB 16,4 s (tối đa 20,3 s) | Đạt |

### 7.2 Nhập PDF với model thật

PDF có chữ thật (tạo bằng PyMuPDF, font Arial tiếng Việt). Trong lúc AI chạy, API khác vẫn trả
lời trong 2–6 ms.

| File | Kết quả |
| --- | --- |
| Bài giảng TCP/UDP, 3 trang, 1 MB | Xong trong **21,3 giây**, 1 lần gọi AI. Tiêu đề "Giao thức TCP và UDP", 12 ý chính, tất cả đúng với tài liệu (bắt tay 3 bước, cổng 80/443/53, header 8 byte và 20 byte, ...) |
| Giáo trình 150 trang, 6 chương khác chủ đề, 1,3 MB | Xong trong **41,5 giây**: 6 phần × ~4 giây + gộp 7 giây. Ghi chú có đủ cả 6 chương (lịch sử máy tính, biểu diễn dữ liệu, kiến trúc, mạng, an toàn thông tin, AI), chứng tỏ AI đọc từ đầu tới cuối sách. Có 1 chi tiết thêm ngoài tài liệu: "mã OTP" ở ý 2FA |

### 7.3 Lỗi tìm thấy ở lượt 1 và cách sửa (AI-07)

| Lỗi ở lượt 1 | Nguyên nhân | Sửa trong `BE/src/ai/index.ts` | Lượt 2 |
| --- | --- | --- | --- |
| 4/4 ghi chú tiếng Anh (N06–N09) bị tóm tắt và ra quiz bằng **tiếng Việt**, sai đặc tả | Prompt viết bằng tiếng Việt, model bỏ qua câu "viết bằng đúng ngôn ngữ của ghi chú" | Hàm `languageRule()` đếm chữ có dấu tiếng Việt để đoán ngôn ngữ rồi ra lệnh rõ "write in English" hoặc "viết bằng tiếng Việt" | 4/4 đúng tiếng Anh |
| Ghi chú dài 12.700 ký tự: tạo quiz lỗi **502** `AI_INVALID_OUTPUT` | Ollama mặc định chỉ có ngữ cảnh 4.096 token, ghi chú dài chiếm hết chỗ nên JSON trả về bị cắt | Tóm tắt và quiz dùng `num_ctx` 16.384 (ghi chú tối đa 20.000 ký tự) | Quiz 201 trong 17,5 s |
| N02 câu "PCB KHÔNG chứa thông tin nào" có **2 đáp án đúng** | Câu hỏi phủ định dễ sinh nhiều đáp án đúng | Prompt yêu cầu chỉ đúng một lựa chọn đúng và tránh câu hỏi "KHÔNG/NOT" | 45/45 câu chỉ một đáp án đúng |
| Đáp án đúng dồn vào B và C (B 20, C 15, A 7, **D chỉ 3** / 45 câu), dễ đoán | Model ít khi đặt đáp án ở D | Hàm `shuffleOptions()` xáo thứ tự 4 lựa chọn bằng code; prompt cấm giải thích nhắc tới chữ cái A–D để giải thích vẫn đúng sau khi xáo | A 7, B 11, C 17, D 10 (sẽ đều hơn vì xáo ngẫu nhiên mỗi quiz) |
| N04 tóm tắt ghi sai ngày khởi nghĩa | Model tự suy diễn | Prompt thêm "không suy diễn thêm ngày tháng hay con số" | **Chưa hết** (vẫn sai ở lượt 2). Đây là giới hạn của model 9B |

Test tự động sau khi sửa: **43/43 pass** (thêm 2 test cho `languageRule` và `shuffleOptions`;
2 test quiz cũ được sửa để không phụ thuộc thứ tự lựa chọn).

### 7.4 Giao diện với model thật

Trên trình duyệt: mở ghi chú "Supply and demand", bấm "Tóm tắt lại" (xong < 6 s, nút chuyển
thành "AI đang tóm tắt..." kèm "Hủy chờ"), bấm "Tạo quiz mới" (chuyển sang trang làm quiz sau
~15 s), trả lời 5 câu, nộp bài: 5/5, hiện đáp án và giải thích tiếng Anh, có dòng "Nội dung AI
cần được kiểm tra lại." Không kiểm thử được nút chọn file PDF trên giao diện vì công cụ trình
duyệt không cho tải file lên; luồng PDF đã chạy qua API ở mục 7.2.

### 7.5 Ghi chú khi chạy test

- `npm test` tải MongoDB 184 MB lần đầu, mạng chậm có thể mất nhiều phút. Nếu máy đã cài
  MongoDB thì dùng luôn bản đó (PowerShell):
  `$env:MONGOMS_SYSTEM_BINARY="C:\Program Files\MongoDB\Server\9.0\bin\mongod.exe"; npm test`
- Dữ liệu thử (2 môn "Kiểm thử AI thật", 20 ghi chú, quiz) đã được xóa sau khi test, dữ liệu cũ
  của nhóm không bị đụng tới.
