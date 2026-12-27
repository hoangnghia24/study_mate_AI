/**
 * Đọc chữ trong file Word (.docx), PowerPoint (.pptx) và Excel (.xlsx). Các loại file này là file ZIP chứa XML,
 * chỉ cần giải nén vài file XML rồi lấy phần chữ, không cần cài Office.
 */
import { posix } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { ApiError } from "../utils/http.js";

/** Tổng dung lượng XML sau khi giải nén, chặn file ZIP cố tình nén cực lớn. */
const MAX_XML_BYTES = 60 * 1024 * 1024;

const unreadable = () => new ApiError(422, "DOC_UNREADABLE", "Không đọc được file (file hỏng, có mật khẩu hoặc không đúng định dạng).");

function unzipXml(data: Uint8Array, wanted: RegExp) {
  let total = 0;
  try {
    const files = unzipSync(data, {
      filter: (file) => {
        if (!wanted.test(file.name)) return false;
        total += file.originalSize;
        if (total > MAX_XML_BYTES) throw new Error("too large");
        return true;
      },
    });
    return new Map(Object.entries(files).map(([name, bytes]) => [name, strFromU8(bytes)]));
  } catch {
    throw unreadable();
  }
}

const decode = (text: string) =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/**
 * Lấy chữ trong các thẻ <w:t>, <a:t>, <m:t> (công thức); hết đoạn văn thì xuống dòng.
 * Trong bảng, các ô của một hàng nằm trên cùng dòng, cách nhau bằng " | ", để AI hiểu ô nào đi với ô nào.
 */
function xmlText(xml: string) {
  // Khung chữ được Word lưu hai lần (Choice và Fallback), bỏ bản dự phòng.
  const source = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "");
  const token =
    /<[wam]:t(?:\s[^>]*)?>([^<]*)<\/[wam]:t>|<w:tab\/>|<[wa]:br(?:\s[^>]*)?\/>|<\/[wa]:p>|<[wa]:tbl>|<\/[wa]:(?:tbl|tr|tc)>/g;
  let text = "";
  // Bảng có thể nằm trong ô của bảng khác, nên giữ một chồng các bảng đang mở.
  const tables: { row: string[]; cell: string }[] = [];
  const add = (piece: string) => {
    const table = tables.at(-1);
    if (table) table.cell += piece;
    else text += piece;
  };
  for (const m of source.matchAll(token)) {
    const table = tables.at(-1);
    if (m[1] !== undefined) add(decode(m[1]));
    else if (m[0] === "<w:tab/>") add("\t");
    else if (/^<[wa]:tbl>$/.test(m[0])) tables.push({ row: [], cell: "" });
    else if (m[0].endsWith(":tc>")) {
      table?.row.push(table.cell.replace(/\s+/g, " ").trim());
      if (table) table.cell = "";
    } else if (m[0].endsWith(":tr>")) {
      if (table) {
        const { row } = table;
        table.row = [];
        tables.pop();
        if (row.some(Boolean)) add(row.join(" | ") + "\n");
        tables.push(table);
      }
    } else if (m[0].endsWith(":tbl>")) tables.pop();
    else add("\n");
  }
  return text.trim();
}

export function readDocx(data: Uint8Array): string {
  const xml = unzipXml(data, /^word\/document\.xml$/).get("word/document.xml");
  if (!xml) throw unreadable();
  return xmlText(xml);
}

/** Các liên kết trong một file .rels: id → {đường dẫn trong file ZIP, loại}. */
function readRels(xml: string, folder: string) {
  const rels = new Map<string, { path: string; type: string }>();
  for (const [tag] of xml.matchAll(/<Relationship\s[^>]*>/g)) {
    const id = attribute(tag, "Id");
    const target = attribute(tag, "Target");
    if (!id || !target) continue;
    const path = target.startsWith("/") ? target.slice(1) : posix.join(folder, target);
    rels.set(id, { path, type: attribute(tag, "Type")?.split("/").at(-1) ?? "" });
  }
  return rels;
}

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** Chữ của từng slide theo đúng thứ tự trình chiếu, kèm ghi chú của người thuyết trình. */
export function readPptx(data: Uint8Array): string[] {
  const files = unzipXml(
    data,
    /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml|slides\/_rels\/slide\d+\.xml\.rels|notesSlides\/notesSlide\d+\.xml)$/,
  );
  const presentation = files.get("ppt/presentation.xml");
  const rels = files.get("ppt/_rels/presentation.xml.rels");
  if (!presentation || !rels) throw unreadable();
  const targets = readRels(rels, "ppt");
  return [...presentation.matchAll(/<p:sldId\s[^>]*r:id="([^"]+)"/g)].map(([, id]) => {
    const path = targets.get(id)?.path ?? "";
    const slide = xmlText(files.get(path) ?? "");
    const slideRels = files.get(path.replace("slides/", "slides/_rels/") + ".rels") ?? "";
    const notesPath = [...readRels(slideRels, "ppt/slides").values()].find((r) => r.type === "notesSlide")?.path;
    const notes = notesPath ? speakerNotes(files.get(notesPath) ?? "") : "";
    return notes ? `${slide}\nGhi chú diễn giả: ${notes}`.trim() : slide;
  });
}

/** Trang ghi chú còn có ô số trang, đầu trang, chân trang; chỉ lấy khung "body" là phần người soạn viết. */
function speakerNotes(xml: string) {
  return xml
    .split("<p:sp>")
    .filter((shape) => /<p:ph\s[^>]*type="body"/.test(shape))
    .map(xmlText)
    .join("\n")
    .trim();
}

/* ---------- Excel ---------- */

/** Bỏ qua các cột quá xa bên phải (ô lạc) để một hàng không dài vô ích. */
const MAX_COLUMNS = 200;

export type Sheet = { name: string; rows: string[] };

type XmlToken = { open?: string; close?: string; selfClosing?: boolean; tag: string; text?: string };

/** Duyệt XML một lượt, bỏ tiền tố namespace (file do phần mềm khác xuất có thể ghi <x:row>). */
function* xmlTokens(xml: string): Generator<XmlToken> {
  for (const m of xml.matchAll(/<(\/?)(?:\w+:)?(\w+)((?:\s[^>]*)?)>|([^<]+)/g)) {
    if (m[4] !== undefined) yield { tag: "", text: m[4] };
    else if (m[1]) yield { tag: m[0], close: m[2] };
    else yield { tag: m[0], open: m[2], selfClosing: m[3].endsWith("/") };
  }
}

/** Bảng chữ dùng chung: mỗi mục <si> có thể gồm nhiều đoạn <t> khác định dạng; <rPh> là phiên âm, bỏ qua. */
function readSharedStrings(xml: string) {
  const strings: string[] = [];
  let current = "";
  let inText = false;
  let inPhonetic = false;
  for (const token of xmlTokens(xml)) {
    if (token.open === "si") {
      current = "";
      if (token.selfClosing) strings.push("");
    } else if (token.close === "si") strings.push(current);
    else if (token.open === "rPh") inPhonetic = true;
    else if (token.close === "rPh") inPhonetic = false;
    else if (token.open === "t") inText = !token.selfClosing;
    else if (token.close === "t") inText = false;
    else if (token.text && inText && !inPhonetic) current += decode(token.text);
  }
  return strings;
}

type NumberStyle = "date" | "time" | "datetime" | "percent" | "number";

function numberStyle(id: number, custom: Map<number, string>): NumberStyle {
  if (id >= 14 && id <= 17) return "date";
  if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) return "time";
  if (id === 22) return "datetime";
  if (id === 9 || id === 10) return "percent";
  // Bỏ chữ trong ngoặc kép, ký tự thoát và [màu]/[điều kiện] trước khi nhận dạng mã ngày giờ.
  const code = (custom.get(id) ?? "").toLowerCase().replace(/"[^"]*"|\\.|\[[^\]]*\]/g, "").split(";")[0];
  const date = /[yd]/.test(code);
  const time = /[hs]/.test(code);
  if (date || time) return date && time ? "datetime" : date ? "date" : "time";
  return code.includes("%") ? "percent" : "number";
}

/** Kiểu số của từng ô: Excel lưu ngày tháng dưới dạng số, chỉ định dạng ô mới cho biết đó là ngày. */
function readNumberStyles(xml: string) {
  const custom = new Map<number, string>();
  const styles: NumberStyle[] = [];
  let inCellXfs = false;
  for (const token of xmlTokens(xml)) {
    if (token.open === "numFmt") custom.set(Number(attribute(token.tag, "numFmtId")), decode(attribute(token.tag, "formatCode") ?? ""));
    else if (token.open === "cellXfs") inCellXfs = true;
    else if (token.close === "cellXfs") inCellXfs = false;
    else if (token.open === "xf" && inCellXfs) styles.push(numberStyle(Number(attribute(token.tag, "numFmtId") ?? 0), custom));
  }
  return styles;
}

const two = (n: number) => String(n).padStart(2, "0");

function formatNumber(raw: string, style: NumberStyle, date1904: boolean) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  // Bỏ sai số dấu phẩy động, ví dụ 0.30000000000000004.
  if (style === "number") return String(Number(value.toPrecision(12)));
  if (style === "percent") return `${Number((value * 100).toPrecision(8))}%`;
  // 25569 = số ngày từ 30/12/1899 (mốc của Excel) tới 1/1/1970.
  const date = new Date(Math.round((value - 25569 + (date1904 ? 1462 : 0)) * 86400) * 1000);
  if (Number.isNaN(date.getTime())) return raw;
  const day = `${two(date.getUTCDate())}/${two(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
  const time = `${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`;
  return style === "date" ? day : style === "time" ? time : `${day} ${time}`;
}

/** "C5" → 2. */
function columnIndex(reference: string | undefined) {
  const letters = /^[A-Z]+/.exec(reference ?? "")?.[0];
  if (!letters) return null;
  return [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
}

/** Mỗi hàng có dữ liệu thành một dòng "ô | ô | ô"; công thức lấy kết quả Excel đã tính và lưu sẵn. */
function readSheetRows(xml: string, strings: string[], styles: NumberStyle[], date1904: boolean) {
  const rows: string[] = [];
  let row: string[] = [];
  let cell = { column: 0, type: "", style: "number" as NumberStyle, text: "" };
  let nextColumn = 0;
  let inValue = false;
  for (const token of xmlTokens(xml)) {
    if (token.open === "row") {
      row = [];
      nextColumn = 0;
    } else if (token.close === "row") {
      while (row.length && !row.at(-1)) row.pop();
      if (row.length) rows.push(Array.from(row, (value) => value ?? "").join(" | "));
    } else if (token.open === "c") {
      const column = columnIndex(attribute(token.tag, "r")) ?? nextColumn;
      nextColumn = column + 1;
      cell = { column, type: attribute(token.tag, "t") ?? "n", style: styles[Number(attribute(token.tag, "s") ?? 0)] ?? "number", text: "" };
    } else if (token.open === "v" || token.open === "t") inValue = !token.selfClosing;
    else if (token.close === "v" || token.close === "t") inValue = false;
    else if (token.text && inValue) cell.text += decode(token.text);
    else if (token.close === "c" && cell.text && cell.column < MAX_COLUMNS) {
      const value =
        cell.type === "s" ? (strings[Number(cell.text)] ?? "")
        : cell.type === "b" ? (cell.text === "1" ? "Đúng" : "Sai")
        : cell.type === "n" ? formatNumber(cell.text, cell.style, date1904)
        : cell.text;
      row[cell.column] = value.replace(/\s+/g, " ").trim();
    }
  }
  return rows;
}

/** Các sheet đang hiển thị (bỏ sheet ẩn), theo đúng thứ tự trong file. */
export function readXlsx(data: Uint8Array): Sheet[] {
  const files = unzipXml(data, /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/);
  const workbook = files.get("xl/workbook.xml");
  const relsXml = files.get("xl/_rels/workbook.xml.rels");
  if (!workbook || !relsXml) throw unreadable();
  const rels = readRels(relsXml, "xl");
  const strings = readSharedStrings(files.get("xl/sharedStrings.xml") ?? "");
  const styles = readNumberStyles(files.get("xl/styles.xml") ?? "");
  const date1904 = /<(?:\w+:)?workbookPr\s[^>]*date1904="(?:1|true)"/.test(workbook);
  const sheets: Sheet[] = [];
  for (const { open, tag } of xmlTokens(workbook)) {
    if (open !== "sheet" || /\sstate="(hidden|veryHidden)"/.test(tag)) continue;
    const id = /\s\w+:id="([^"]+)"/.exec(tag)?.[1] ?? "";
    const xml = files.get(rels.get(id)?.path ?? "");
    if (xml) sheets.push({ name: decode(attribute(tag, "name") ?? ""), rows: readSheetRows(xml, strings, styles, date1904) });
  }
  return sheets;
}

/**
 * Cắt một sheet thành các đoạn ≤ `size` ký tự theo ranh giới hàng.
 * Đoạn nào cũng nhắc lại tên sheet và hàng tiêu đề, để AI đọc giữa bảng vẫn biết cột đó là gì.
 */
export function splitSheet(sheet: Sheet, size: number): string[] {
  if (!sheet.rows.length) return [];
  // Hàng tiêu đề: hàng đầu tiên có từ hai ô trở lên (bên trên thường là tên bảng nằm trong một ô).
  const headerAt = sheet.rows.slice(0, 10).findIndex((row) => row.split(" | ").filter(Boolean).length >= 2);
  const title = `Sheet "${sheet.name}"`;
  const header = headerAt < 0 ? "" : sheet.rows[headerAt].slice(0, size / 4);
  const blocks: string[] = [];
  let current = title;
  sheet.rows.forEach((row, i) => {
    const line = row.slice(0, size / 2);
    if (current.length + line.length + 1 > size) {
      blocks.push(current);
      current = header && i > headerAt ? `${title} (tiếp)\n${header}` : `${title} (tiếp)`;
    }
    current += `\n${line}`;
  });
  blocks.push(current);
  return blocks;
}
