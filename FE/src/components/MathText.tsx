"use client";

import { Fragment, useMemo } from "react";
import { mathHtml, splitValidMath } from "@/lib/math";

/** Chữ do AI hoặc người dùng viết (câu hỏi, thẻ, câu trả lời...), phần nằm giữa hai dấu $ được vẽ thành công thức. */
export function MathText({ text }: { text: string }) {
  const parts = useMemo(
    () => splitValidMath(text).map((part) => (typeof part === "string" ? part : { html: mathHtml(part.latex, part.display) })),
    [text],
  );
  return parts.map((part, i) =>
    typeof part === "string" ? <Fragment key={i}>{part}</Fragment> : <span key={i} dangerouslySetInnerHTML={{ __html: part.html }} />,
  );
}
