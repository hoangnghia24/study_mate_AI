"use client";

import { useRef, useState } from "react";
import { exportPdf, exportWord } from "@/lib/exportFile";
import { useToast } from "./ToastProvider";

/** Nút "Xuất file": mỗi mục có hai lựa chọn Word và PDF. */
export function ExportMenu({ title, items }: { title: string; items: { label: string; html: () => string }[] }) {
  const toast = useToast();
  const menu = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState(false);

  async function run(html: string, format: "word" | "pdf") {
    if (menu.current) menu.current.open = false;
    setBusy(true);
    try {
      await (format === "word" ? exportWord : exportPdf)(title, html);
    } catch (e) {
      console.error(e);
      toast("Không xuất được file, hãy thử lại.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details ref={menu} className="relative">
      <summary className="btn-outline cursor-pointer list-none">{busy ? "Đang xuất..." : "⬇ Xuất file"}</summary>
      <div className="absolute left-0 z-30 mt-2 w-56 rounded-xl border border-line bg-white p-1.5 text-sm shadow-lg md:left-auto md:right-0">
        {items.map((item) => (
          <div key={item.label}>
            <button disabled={busy} onClick={() => run(item.html(), "word")} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-canvas">Word: {item.label}</button>
            <button disabled={busy} onClick={() => run(item.html(), "pdf")} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-canvas">In / PDF: {item.label}</button>
          </div>
        ))}
      </div>
    </details>
  );
}
