/** Seed dữ liệu demo (BE-12): 2 môn, 4 ghi chú, 1 quiz mẫu. Chạy: npm run seed */
import mongoose from "mongoose";
import { config } from "./config.js";
import { Note } from "./models/Note.js";
import { Quiz } from "./models/Quiz.js";
import { Subject } from "./models/Subject.js";

const opts = (a: string, b: string, c: string, d: string) =>
  [a, b, c, d].map((text, i) => ({ key: "ABCD"[i], text }));

async function seed() {
  await mongoose.connect(config.mongoUri);
  await Promise.all([Quiz.deleteMany({}), Note.deleteMany({}), Subject.deleteMany({})]);

  const [ml, db] = await Subject.create([
    { name: "Machine Learning", color: "#7045B5" },
    { name: "Cơ sở dữ liệu", color: "#3B82F6" },
  ]);

  const [mlNote] = await Note.create([
    {
      title: "Các mô hình Machine Learning",
      subject: ml._id,
      content:
        "Supervised learning học từ dữ liệu có nhãn và gồm hai nhóm chính: hồi quy (dự đoán giá trị liên tục) và phân loại (dự đoán nhãn rời rạc). " +
        "Unsupervised learning làm việc với dữ liệu không nhãn, ví dụ phân cụm K-means. " +
        "Dữ liệu thường được chia thành tập huấn luyện và tập kiểm thử để đánh giá mô hình. Accuracy là tỷ lệ dự đoán đúng trên tổng số mẫu.",
    },
    {
      title: "Đánh giá mô hình",
      subject: ml._id,
      content:
        "Precision đo tỷ lệ dự đoán dương đúng trong tất cả dự đoán dương. Recall đo tỷ lệ mẫu dương được tìm thấy. " +
        "F1-score là trung bình điều hòa của precision và recall. Overfitting xảy ra khi mô hình học thuộc tập huấn luyện.",
    },
    {
      title: "SQL và truy vấn dữ liệu",
      subject: db._id,
      content:
        "SELECT dùng để lấy dữ liệu, WHERE để lọc, JOIN để kết hợp bảng theo khóa. GROUP BY gom nhóm và thường đi với hàm COUNT, SUM, AVG. " +
        "ORDER BY sắp xếp kết quả tăng hoặc giảm dần.",
    },
    {
      title: "Chuẩn hóa cơ sở dữ liệu",
      subject: db._id,
      content:
        "Chuẩn hóa giúp giảm dư thừa dữ liệu. 1NF yêu cầu giá trị nguyên tố, 2NF loại bỏ phụ thuộc bộ phận, 3NF loại bỏ phụ thuộc bắc cầu.",
    },
  ]);

  await Quiz.create({
    note: mlNote._id,
    model: "seed",
    questions: [
      { question: "Supervised learning học từ loại dữ liệu nào?", options: opts("Dữ liệu không nhãn", "Dữ liệu có nhãn", "Chỉ dữ liệu ảnh", "Dữ liệu ngẫu nhiên"), correctKey: "B", explanation: "Supervised learning dùng dữ liệu đã có nhãn để học." },
      { question: "Hồi quy dự đoán loại kết quả nào?", options: opts("Giá trị liên tục", "Nhãn rời rạc", "Cụm dữ liệu", "Không dự đoán gì"), correctKey: "A", explanation: "Hồi quy dự đoán giá trị số liên tục." },
      { question: "K-means thuộc nhóm phương pháp nào?", options: opts("Hồi quy", "Phân loại", "Unsupervised learning", "Supervised learning"), correctKey: "C", explanation: "K-means phân cụm dữ liệu không nhãn." },
      { question: "Tập kiểm thử dùng để làm gì?", options: opts("Tăng số lượng dữ liệu", "Gán nhãn dữ liệu", "Huấn luyện thêm", "Đánh giá mô hình"), correctKey: "D", explanation: "Tập kiểm thử dùng để đánh giá mô hình sau khi huấn luyện." },
      { question: "Accuracy biểu thị điều gì?", options: opts("Tỷ lệ dự đoán đúng", "Tỷ lệ dữ liệu thiếu", "Số cụm dữ liệu", "Thời gian huấn luyện"), correctKey: "A", explanation: "Accuracy là tỷ lệ dự đoán đúng trên tổng số mẫu." },
    ],
  });

  console.log("Đã seed 2 môn học, 4 ghi chú và 1 quiz mẫu.");
  await mongoose.disconnect();
}

seed().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
