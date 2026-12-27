"use client";

import Link from "next/link";
import { useState } from "react";
import { AskAI } from "@/components/AskAI";
import { useSubjects } from "@/components/SubjectsProvider";

const SUGGESTIONS = ["Các ý chính của môn này là gì?", "So sánh các khái niệm quan trọng", "Tôi nên ôn phần nào trước khi thi?"];

/** Hỏi AI trên mọi ghi chú của một môn: máy chủ tìm các đoạn liên quan rồi AI trả lời kèm nguồn. */
export default function AskPage() {
  const { subjects } = useSubjects();
  const [picked, setPicked] = useState("");
  const subject = subjects.find((s) => s.id === picked) ?? subjects[0];

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Hỏi AI theo môn</h1>
          <p className="mt-1 text-sm text-muted">AI tìm trong mọi ghi chú của môn bạn chọn và cho biết câu trả lời lấy từ ghi chú nào.</p>
        </div>
        {subjects.length > 0 && (
          <select className="input w-full sm:w-56" value={subject.id} onChange={(e) => setPicked(e.target.value)} aria-label="Môn học">
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </div>
      {subject ? (
        <AskAI
          key={subject.id}
          path={`/subjects/${subject.id}/questions`}
          title={`💬 ${subject.name}`}
          hint="AI chỉ dùng ghi chú của bạn, không dùng kiến thức bên ngoài. Lần hỏi đầu tiên của mỗi môn chậm hơn vì AI phải đọc các ghi chú."
          placeholder="Đặt câu hỏi về môn này..."
          suggestions={SUGGESTIONS}
        />
      ) : (
        <p className="card p-6 text-sm text-muted">Bạn chưa có môn học nào. <Link href="/notes/new" className="font-semibold text-primary">Tạo ghi chú đầu tiên →</Link></p>
      )}
    </div>
  );
}
