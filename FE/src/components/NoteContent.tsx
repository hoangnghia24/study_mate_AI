"use client";

import DOMPurify from "dompurify";
import { useMemo, useRef } from "react";
import { drawMathIn, markMath } from "@/lib/math";
import { toHtml } from "@/lib/noteHtml";

/** Cấp của một khối có thể thu gọn: tiêu đề 1–4, hoặc 5 cho đoạn chỉ gồm chữ in đậm (như "**Phần 1:**"). */
function sectionLevel(el: Element) {
  const heading = /^H([1-4])$/.exec(el.tagName);
  if (heading) return Number(heading[1]);
  if (el.tagName !== "P") return 0;
  const text = el.textContent?.trim() ?? "";
  if (!text || text.length > 150) return 0;
  const bold = Array.from(el.querySelectorAll("strong, b"))
    .filter((b) => !b.parentElement?.closest("strong, b"))
    .map((b) => b.textContent ?? "")
    .join("")
    .trim();
  return bold === text ? 5 : 0;
}

/** Bọc mỗi tiêu đề / dòng in đậm và phần nội dung bên dưới nó vào <details> để bấm thu gọn/mở rộng. */
function groupSections(doc: Document, nodes: Element[]): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const level = sectionLevel(node);
    if (!level) {
      out.push(node);
      continue;
    }
    const body: Element[] = [];
    while (i + 1 < nodes.length) {
      const next = sectionLevel(nodes[i + 1]);
      if (next && next <= level) break;
      body.push(nodes[++i]);
    }
    if (!body.length) {
      out.push(node);
      continue;
    }
    const details = doc.createElement("details");
    details.className = "note-section";
    details.open = true;
    const summary = doc.createElement("summary");
    summary.title = "Bấm để thu gọn / mở rộng";
    summary.appendChild(node);
    const inner = doc.createElement("div");
    inner.className = "note-section-body";
    groupSections(doc, body).forEach((child) => inner.appendChild(child));
    details.append(summary, inner);
    out.push(details);
  }
  return out;
}

function buildHtml(content: string) {
  const clean = DOMPurify.sanitize(toHtml(content), { ADD_ATTR: ["target"] });
  const doc = new DOMParser().parseFromString(`<div>${clean}</div>`, "text/html");
  const root = doc.body.firstElementChild!;
  markMath(root);
  const grouped = groupSections(doc, Array.from(root.children));
  root.replaceChildren(...grouped);
  // Vẽ công thức sau khi đã lọc HTML và chia mục, để không lọc mất và không đếm nhầm chữ của KaTeX.
  drawMathIn(root);
  return { html: root.innerHTML, sections: doc.querySelectorAll("details").length };
}

/** Hiển thị nội dung ghi chú (định dạng, bảng, ảnh) với nút thu gọn từng mục. */
export function NoteContent({ content }: { content: string }) {
  const box = useRef<HTMLDivElement>(null);
  const { html, sections } = useMemo(
    () => (typeof window === "undefined" ? { html: "", sections: 0 } : buildHtml(content)),
    [content],
  );

  function setAll(open: boolean) {
    box.current?.querySelectorAll("details").forEach((d) => (d.open = open));
  }

  return (
    <article className="card p-6">
      {sections > 0 && (
        <div className="mb-3 flex justify-end gap-2 border-b border-line pb-3 text-xs">
          <button type="button" onClick={() => setAll(false)} className="btn-outline px-3 py-1 text-xs">▸ Thu gọn tất cả</button>
          <button type="button" onClick={() => setAll(true)} className="btn-outline px-3 py-1 text-xs">▾ Mở rộng tất cả</button>
        </div>
      )}
      <div ref={box} className="note-body" dangerouslySetInnerHTML={{ __html: html }} />
    </article>
  );
}
