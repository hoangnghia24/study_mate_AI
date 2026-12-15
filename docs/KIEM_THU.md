# Biên bản kiểm thử StudyMate AI

Ngày kiểm thử: 15/12/2026. Người kiểm thử: Claude, đóng vai tester độc lập.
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

41/41 test pass.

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
| Gửi 4 file cùng lúc | 3 file vào hàng đợi chạy lần lượt, file thứ 4 nhận 429 `PDF_BUSY` |

## 5. Lỗi phát hiện và đã sửa trong lúc kiểm thử

- Trên màn hình 375 px, ô tìm kiếm bị ép hẹp cạnh ô chọn môn. Đã sửa: hai ô xếp thành hai
  dòng trên điện thoại.

## 6. Hạn chế còn lại

- Chưa chấm chất lượng nội dung AI (mục 7.6, AI-06/AI-07) vì cần model thật trên laptop
  của nhóm. Cần chạy bộ 10 ghi chú thử với `qwen2.5:3b` hoặc `qwen3.5:9b` và ghi thời gian.
- Ghi chú từ PDF dài là kết quả đọc mẫu 6 đoạn rải đều, không phải đọc từng trang. Tăng
  `PDF_MAX_PARTS` để đọc kỹ hơn (chậm hơn).
- "Hủy chờ" chỉ dừng chờ ở trình duyệt; nếu AI chạy xong ở máy chủ thì kết quả vẫn được lưu.
- Không có đăng nhập (đúng phạm vi v1), điểm số dùng chung cho cả ứng dụng.
