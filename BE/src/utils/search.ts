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
