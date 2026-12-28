/**
 * Công thức toán trong ghi chú là LaTeX đặt giữa $...$ (cùng dòng) hoặc $$...$$ (dòng riêng).
 * AI đọc và viết công thức cùng cách này; trang web nhận ra và vẽ lại bằng KaTeX.
 */
const FORMULA = /\$\$[^$]+\$\$|\$[^$\n]+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/g;

/** Dặn AI cách viết công thức, chỉ thêm khi ghi chú có công thức để không ảnh hưởng ghi chú khác. */
export const mathRule = (text: string) =>
  text.search(FORMULA) >= 0
    ? " Công thức toán trong ghi chú là LaTeX đặt giữa hai dấu $. Khi nhắc tới công thức, viết LaTeX giữa hai dấu $ như trong ghi chú."
    : "";

/** Như FORMULA nhưng cho xuống dòng bên trong, vì "\neq" viết thiếu dấu "\" đã thành xuống dòng + "eq". */
const DAMAGED = /\$\$[^$]+\$\$|\$[^$]+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/g;

/** Lệnh LaTeX bắt đầu bằng "n", để phân biệt "\nu" với dấu xuống dòng thật. */
const N_COMMANDS = /\n(?=(?:u|e|eq|eg|i|ot|otin|abla|mid|exists|cong|leq|geq|less|gtr|parallel|earrow|warrow|subseteq|supseteq)(?![a-zA-Z]))/g;

function restoreCommands(formula: string) {
  // AI cũng hay viết dư dấu "\": "\\frac" là xuống dòng + chữ "frac". Trong bảng, ma trận thì "\\" là xuống dòng thật.
  const single = formula.includes("\\begin") ? formula : formula.replace(/\\\\(?=[a-zA-Z]{2})/g, "\\");
  return single
    .replace(/\f/g, "\\f")
    .replace(/[\b]/g, "\\b")
    .replace(/\t(?=[a-zA-Z])/g, "\\t")
    .replace(/\r(?=[a-zA-Z])/g, "\\r")
    .replace(N_COMMANDS, "\\n");
}

function restoreIn(value: unknown): unknown {
  if (typeof value === "string") return value.replace(DAMAGED, restoreCommands);
  if (Array.isArray(value)) return value.map(restoreIn);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, restoreIn(v)]));
  return value;
}

/**
 * Đọc JSON do AI viết. AI hay quên nhân đôi dấu "\" của LaTeX: "\sum" làm hỏng cả JSON, còn "\frac" và "\theta"
 * bị hiểu thành ký tự điều khiển + "rac", "heta". Sửa cả hai trường hợp để không mất công thức hay phải gọi lại AI.
 */
export function parseAiJson(raw: string): unknown {
  const escaped = raw.replace(/\\(?:(u[0-9a-fA-F]{4}|["\\/bfnrt])|)/g, (match, valid) => (valid ? match : "\\\\"));
  return restoreIn(JSON.parse(escaped));
}
