/**
 * Tìm kiếm không phân biệt dấu tiếng Việt: gõ "mang may tinh" vẫn khớp "Mạng máy tính".
 * Mỗi nguyên âm/đ trong từ khóa được đổi thành nhóm ký tự gồm mọi dạng có dấu của nó.
 */
const GROUPS = [
  "aàáảãạăằắẳẵặâầấẩẫậ",
  "eèéẻẽẹêềếểễệ",
  "iìíỉĩị",
  "oòóỏõọôồốổỗộơờớởỡợ",
  "uùúủũụưừứửữự",
  "yỳýỷỹỵ",
  "dđ",
];

const groupOf = new Map<string, string>();
for (const group of GROUPS) {
  const all = group + group.toUpperCase();
  for (const char of all) groupOf.set(char, all);
}

export function accentInsensitiveRegex(keyword: string): RegExp {
  let pattern = "";
  for (const char of keyword.normalize("NFC").trim().replace(/\s+/g, " ")) {
    const group = groupOf.get(char);
    pattern += group ? `[${group}]` : char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(pattern, "i");
}

const fold = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");

/** Các từ (bỏ dấu, chữ thường) để so hai đoạn chữ có cùng nói về một thứ không; bỏ từ quá ngắn. */
export const words = (text: string) => fold(text).split(/[^a-z0-9]+/).filter((w) => w.length > 1);
