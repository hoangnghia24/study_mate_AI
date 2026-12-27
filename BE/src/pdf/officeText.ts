/**
 * Đọc chữ trong file Word (.docx) và PowerPoint (.pptx). Hai loại file này là file ZIP chứa XML,
 * chỉ cần giải nén vài file XML rồi lấy phần chữ, không cần cài Office.
 */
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

/** Lấy chữ trong các thẻ <w:t>, <a:t>, <m:t> (công thức); hết đoạn văn thì xuống dòng. */
function xmlText(xml: string) {
  // Khung chữ được Word lưu hai lần (Choice và Fallback), bỏ bản dự phòng.
  const source = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "");
  let text = "";
  for (const m of source.matchAll(/<[wam]:t(?:\s[^>]*)?>([^<]*)<\/[wam]:t>|<w:tab\/>|<[wa]:br(?:\s[^>]*)?\/>|<\/[wa]:p>/g)) {
    if (m[1] !== undefined) text += decode(m[1]);
    else text += m[0] === "<w:tab/>" ? "\t" : "\n";
  }
  return text.trim();
}

export function readDocx(data: Uint8Array): string {
  const xml = unzipXml(data, /^word\/document\.xml$/).get("word/document.xml");
  if (!xml) throw unreadable();
  return xmlText(xml);
}

/** Chữ của từng slide theo đúng thứ tự trình chiếu. */
export function readPptx(data: Uint8Array): string[] {
  const files = unzipXml(data, /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml)$/);
  const presentation = files.get("ppt/presentation.xml");
  const rels = files.get("ppt/_rels/presentation.xml.rels");
  if (!presentation || !rels) throw unreadable();
  const targets = new Map<string, string>();
  for (const [tag] of rels.matchAll(/<Relationship\s[^>]*>/g)) {
    const id = /\sId="([^"]+)"/.exec(tag)?.[1];
    const target = /\sTarget="([^"]+)"/.exec(tag)?.[1];
    if (id && target) targets.set(id, target.startsWith("/") ? target.slice(1) : `ppt/${target}`);
  }
  return [...presentation.matchAll(/<p:sldId\s[^>]*r:id="([^"]+)"/g)].map(([, id]) =>
    xmlText(files.get(targets.get(id) ?? "") ?? ""),
  );
}
