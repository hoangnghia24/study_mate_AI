// Xuất ghi chú và quiz ra Word (thư viện docx, chỉ tải khi bấm xuất) hoặc PDF (hộp thoại in của trình duyệt).
import DOMPurify from "dompurify";
import type { ParagraphChild } from "docx";
import { type FullQuestion, isTextType } from "./api";
import { drawMathIn, latexOf, markMath, MATH_SELECTOR } from "./math";
import { wordMath } from "./mathWord";
import { escapeHtml, toHtml } from "./noteHtml";

export const noteHtml = (title: string, content: string) => `<h1>${escapeHtml(title)}</h1>${toHtml(content)}`;

/** Đề quiz để in; có `withAnswers` thì thêm phần đáp án và giải thích ở cuối. */
export function quizHtml(title: string, questions: FullQuestion[], withAnswers: boolean) {
  const list = questions.map(
    (q, i) =>
      `<p><strong>Câu ${i + 1}.</strong> ${escapeHtml(q.question)}</p>` +
      q.options.map((o) => `<p>${o.key}. ${escapeHtml(o.text)}</p>`).join("") +
      // Chỗ để viết tay câu trả lời ngắn (câu điền từ đã có chỗ trống trong câu).
      (q.type === "short" ? `<p>${".".repeat(100)}</p>`.repeat(2) : ""),
  );
  const answers = questions.map(
    (q, i) => `<p><strong>Câu ${i + 1}: ${isTextType(q.type) ? escapeHtml(q.acceptedAnswers.join(" / ")) : `${q.correctKey}.`}</strong> ${escapeHtml(q.explanation)}</p>` +
      (q.quote ? `<p><em>Trích ghi chú: “${escapeHtml(q.quote)}”</em></p>` : ""),
  );
  return `<h1>${escapeHtml(title)}</h1>${list.join("")}${withAnswers ? `<h2>Đáp án</h2>${answers.join("")}` : ""}`;
}

/** Nội dung đã lọc, công thức (kể cả $...$ trong câu hỏi quiz) thành phần tử riêng. */
function cleanBody(html: string) {
  const { body } = new DOMParser().parseFromString(DOMPurify.sanitize(html, { ADD_ATTR: ["target"] }), "text/html");
  markMath(body);
  return body;
}

const fileName = (title: string) => title.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "StudyMate";

/* ---------- PDF ---------- */

/** Mở hộp thoại in với riêng nội dung này; người dùng chọn "Lưu dưới dạng PDF". */
export async function exportPdf(title: string, html: string) {
  const body = cleanBody(html);
  drawMathIn(body);
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map((el) => el.outerHTML).join("");
  const frame = document.createElement("iframe");
  frame.title = "Bản in";
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  frame.srcdoc =
    `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(fileName(title))}</title>${styles}` +
    "<style>@page{margin:18mm}body{background:#fff}h1,h2,h3{break-after:avoid}img,tr,.katex-display{break-inside:avoid}</style></head>" +
    `<body class="note-body">${body.innerHTML}</body></html>`;
  // Chờ cả kiểu chữ và hình ảnh tải xong rồi mới in.
  await new Promise<void>((resolve) => {
    frame.onload = () => resolve();
    document.body.appendChild(frame);
  });
  // Phông công thức chỉ bắt đầu tải khi trang dựng xong.
  await frame.contentDocument!.fonts.ready;
  // Tên file PDF gợi ý lấy theo tiêu đề trang.
  const pageTitle = document.title;
  document.title = fileName(title);
  frame.contentWindow!.onafterprint = () => frame.remove();
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
  document.title = pageTitle;
}

/* ---------- Word ---------- */

type Style = { bold?: boolean; italics?: boolean; underline?: object; strike?: boolean; color?: string; font?: string; fill?: string };

/** "rgb(163, 50, 58)" hoặc "#a3323a" → "A3323A" cho Word. */
function hexColor(value: string) {
  const rgb = /^rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(value);
  if (rgb) return rgb.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase();
  return /^#[0-9a-f]{6}$/i.test(value) ? value.slice(1).toUpperCase() : undefined;
}

const MAX_IMAGE_WIDTH = 600;

/** Tải ảnh rồi đổi sang PNG (Word không đọc được WEBP). Không tải được (ảnh ở web khác) thì trả null. */
async function loadImage(img: HTMLImageElement) {
  try {
    const response = await fetch(img.src);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) return null;
    const width = Math.min(MAX_IMAGE_WIDTH, Number(img.getAttribute("width")) || bitmap.width);
    return { data: await png.arrayBuffer(), width: Math.round(width), height: Math.round((bitmap.height * width) / bitmap.width) };
  } catch {
    return null;
  }
}

export async function exportWord(title: string, html: string) {
  const docx = await import("docx");
  const root = cleanBody(html);
  const headings: Record<string, (typeof docx.HeadingLevel)[keyof typeof docx.HeadingLevel]> = {
    H1: docx.HeadingLevel.HEADING_1,
    H2: docx.HeadingLevel.HEADING_2,
    H3: docx.HeadingLevel.HEADING_3,
    H4: docx.HeadingLevel.HEADING_4,
  };
  const BLOCKS = /^(P|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|HR|DIV)$/;
  type Block = InstanceType<typeof docx.Paragraph> | InstanceType<typeof docx.Table>;
  type ParagraphOptions = Exclude<ConstructorParameters<typeof docx.Paragraph>[0], string>;
  let orderedLists = 0;

  /** Công thức sửa được trong Word. */
  function formula(el: HTMLElement) {
    const xml = wordMath(latexOf(el), el.dataset.math === "block");
    // docx không khai báo kiểu cho XML nhập sẵn, nhưng ghi ra đúng như một phần của đoạn văn.
    return xml ? (docx.ImportedXmlComponent.fromXmlString(xml) as unknown as ParagraphChild) : new docx.TextRun({ text: el.textContent ?? "" });
  }

  /** Chữ, liên kết, ảnh trong một đoạn văn. */
  async function inline(node: Node, style: Style): Promise<ParagraphChild[]> {
    if (node.nodeType === Node.TEXT_NODE) {
      const { fill, ...run } = style;
      return node.textContent ? [new docx.TextRun({ text: node.textContent, ...run, ...(fill && { shading: { type: docx.ShadingType.CLEAR, fill } }) })] : [];
    }
    if (!(node instanceof Element)) return [];
    if (node.tagName === "BR") return [new docx.TextRun({ break: 1 })];
    if (node.tagName === "IMG") {
      const image = await loadImage(node as HTMLImageElement);
      return [image
        ? new docx.ImageRun({ type: "png", data: image.data, transformation: { width: image.width, height: image.height } })
        : new docx.TextRun({ text: "[Hình ảnh]", italics: true })];
    }
    if (node.matches(MATH_SELECTOR)) return [formula(node as HTMLElement)];
    const css = (node as HTMLElement).style;
    const next: Style = { ...style };
    if (/^(STRONG|B|TH)$/.test(node.tagName)) next.bold = true;
    if (/^(EM|I)$/.test(node.tagName)) next.italics = true;
    if (node.tagName === "U") next.underline = {};
    if (node.tagName === "S") next.strike = true;
    if (node.tagName === "CODE") next.font = "Consolas";
    if (node.tagName === "MARK") next.fill = hexColor(css?.backgroundColor ?? "") ?? "FFF2A8";
    next.color = hexColor(css?.color ?? "") ?? next.color;
    const children = await inlineAll(node, node.tagName === "A" ? { ...next, color: "2E5E52", underline: {} } : next);
    const href = node.tagName === "A" ? (node as HTMLAnchorElement).getAttribute("href") : null;
    return href && /^https?:/.test(href) ? [new docx.ExternalHyperlink({ link: href, children })] : children;
  }

  async function inlineAll(parent: Node, style: Style) {
    const out: ParagraphChild[] = [];
    for (const child of Array.from(parent.childNodes)) out.push(...(await inline(child, style)));
    return out;
  }

  /** Các khối (đoạn, danh sách, bảng...) bên trong một phần tử. */
  async function blocks(parent: Element, options: ParagraphOptions = {}, style: Style = {}): Promise<Block[]> {
    const out: Block[] = [];
    let loose: ParagraphChild[] = [];
    const flush = () => {
      if (loose.length) out.push(new docx.Paragraph({ ...options, children: loose }));
      loose = [];
    };
    for (const child of Array.from(parent.childNodes)) {
      if (!(child instanceof Element) || !BLOCKS.test(child.tagName)) {
        if (child instanceof Element || child.textContent?.trim()) loose.push(...(await inline(child, style)));
        continue;
      }
      flush();
      out.push(...(await block(child, options, style)));
    }
    flush();
    return out;
  }

  async function block(el: Element, options: ParagraphOptions, style: Style): Promise<Block[]> {
    if (el.tagName === "UL" || el.tagName === "OL") {
      const level = Math.min(3, (options.numbering ? options.numbering.level : -1) + 1);
      const reference = el.tagName === "UL" ? "bullets" : "numbers";
      const numbering = { reference, level, instance: el.tagName === "OL" ? ++orderedLists : 0 };
      const out: Block[] = [];
      for (const li of Array.from(el.children)) out.push(...(await blocks(li, { ...options, numbering }, style)));
      return out;
    }
    if (el.tagName === "TABLE") return [await table(el), new docx.Paragraph({})];
    if (el.tagName === "HR") return [new docx.Paragraph({ border: { bottom: { style: docx.BorderStyle.SINGLE, size: 6, color: "CFD6D1", space: 1 } } })];
    if (el.tagName === "BLOCKQUOTE") return blocks(el, { ...options, indent: { left: 480 } }, { ...style, italics: true, color: "6B7570" });
    if (el.tagName === "DIV") return blocks(el, options, style);
    if (el.tagName === "PRE") {
      return (el.textContent ?? "").replace(/\n$/, "").split("\n").map(
        (line) => new docx.Paragraph({ ...options, children: [new docx.TextRun({ text: line, font: "Consolas" })] }),
      );
    }
    if (el.matches(MATH_SELECTOR)) return [new docx.Paragraph({ ...options, spacing: { before: 60, after: 120, line: 240, lineRule: docx.LineRuleType.AUTO }, children: [formula(el as HTMLElement)] })];
    const align = (el as HTMLElement).style.textAlign;
    const alignment = ({ center: "center", right: "right", justify: "both" } as const)[align as "center" | "right" | "justify"];
    return [new docx.Paragraph({
      ...options,
      ...(headings[el.tagName] && { heading: headings[el.tagName], keepNext: true }),
      ...(alignment && { alignment }),
      children: await inlineAll(el, style),
    })];
  }

  async function table(el: Element) {
    const rows = Array.from(el.querySelectorAll("tr"));
    const columns = Math.max(1, ...rows.map((row) => Array.from(row.children).reduce((n, cell) => n + ((cell as HTMLTableCellElement).colSpan || 1), 0)));
    const width = Math.floor(9000 / columns);
    return new docx.Table({
      columnWidths: Array(columns).fill(width),
      rows: await Promise.all(rows.map(async (row) => new docx.TableRow({
        children: await Promise.all(Array.from(row.children).map(async (cell) => {
          const { colSpan, rowSpan } = cell as HTMLTableCellElement;
          const isHead = cell.tagName === "TH";
          const children = await blocks(cell, {}, isHead ? { bold: true } : {});
          return new docx.TableCell({
            columnSpan: colSpan || 1,
            rowSpan: rowSpan || 1,
            width: { size: width * (colSpan || 1), type: docx.WidthType.DXA },
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            ...(isHead && { shading: { type: docx.ShadingType.CLEAR, fill: "E3EEE9" } }),
            // Word bắt buộc mỗi ô có ít nhất một đoạn văn.
            children: children.length ? children : [new docx.Paragraph({})],
          });
        })),
      }))),
    });
  }

  const levels = (format: "bullet" | "decimal") =>
    [0, 1, 2, 3].map((level) => ({
      level,
      format: docx.LevelFormat[format === "bullet" ? "BULLET" : "DECIMAL"],
      text: format === "bullet" ? ["•", "◦", "▪", "•"][level] : `%${level + 1}.`,
      style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
    }));
  const heading = (size: number, color: string) => ({
    run: { font: "Arial", size, bold: true, color },
    paragraph: { spacing: { before: 240, after: 120 }, keepNext: true },
  });
  const file = new docx.Document({
    title,
    styles: {
      default: {
        document: { run: { font: "Arial", size: 22 }, paragraph: { spacing: { after: 100, line: 300, lineRule: docx.LineRuleType.AUTO } } },
        heading1: heading(36, "1D2B26"),
        heading2: heading(28, "2E5E52"),
        heading3: heading(24, "1D2B26"),
        heading4: heading(22, "1D2B26"),
      },
    },
    numbering: { config: [{ reference: "bullets", levels: levels("bullet") }, { reference: "numbers", levels: levels("decimal") }] },
    sections: [{ children: await blocks(root) }],
  });

  const url = URL.createObjectURL(await docx.Packer.toBlob(file));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileName(title)}.docx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
