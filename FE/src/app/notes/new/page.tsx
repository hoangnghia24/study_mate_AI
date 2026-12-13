import Link from "next/link";
import { NoteForm } from "@/components/NoteForm";
import { PdfImport } from "@/components/PdfImport";

export default function NewNotePage() {
  return (
    <div className="max-w-3xl">
      <Link href="/notes" className="text-sm text-muted hover:text-ink">← Tất cả ghi chú</Link>
      <h1 className="mb-6 mt-2 text-3xl font-bold">Tạo ghi chú mới</h1>
      <PdfImport />
      <h2 className="mb-3 text-lg font-semibold">Hoặc tự viết ghi chú</h2>
      <NoteForm />
    </div>
  );
}
