"use client";

import { Editor, EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { TableKit } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import TextAlign from "@tiptap/extension-text-align";
import Highlight from "@tiptap/extension-highlight";
import { ChangeEvent, ReactNode, useEffect, useRef, useState } from "react";
import { api, ApiError, errorText } from "@/lib/api";
import { markMathHtml, pastedMathHtml } from "@/lib/math";
import { cursorAfterMath, MathBlock, MathEdit, MathInline } from "@/lib/mathNodes";
import { htmlText, toHtml } from "@/lib/noteHtml";
import { MathDialog } from "./MathDialog";

const FONTS = [
  { label: "Mặc định", value: "" },
  { label: "Arial", value: "Arial, sans-serif" },
  { label: "Times New Roman", value: '"Times New Roman", serif' },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Tahoma", value: "Tahoma, sans-serif" },
  { label: "Verdana", value: "Verdana, sans-serif" },
  { label: "Courier New", value: '"Courier New", monospace' },
];
const SIZES = ["12px", "14px", "16px", "18px", "20px", "24px", "28px", "32px", "40px"];
const COLORS = ["#1d2b26", "#a3323a", "#d9480f", "#e8a400", "#2b8a3e", "#2e5e52", "#1c7ed6", "#7045b5", "#868e96"];
const HIGHLIGHTS = ["#fff3bf", "#d3f9d8", "#d0ebff", "#ffe3e3", "#efe8fa"];

const IMAGE_MAX_MB = 5;

/** Cách để form cha chèn thêm nội dung (ví dụ ý chính từ PDF) vào cuối ghi chú. */
export type RichEditorHandle = { appendHtml: (html: string) => void };

type Props = {
  value: string;
  onChange: (html: string, textLength: number) => void;
  invalid?: boolean;
  handleRef?: (handle: RichEditorHandle | null) => void;
};

/** Trình soạn thảo ghi chú: cỡ/màu/kiểu chữ, tiêu đề, danh sách, bảng, hình ảnh... Trả về HTML. */
export function RichEditor({ value, onChange, invalid, handleRef }: Props) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  // Hộp thoại công thức: `pos` là vị trí công thức đang sửa, không có thì chèn mới tại con trỏ.
  const [math, setMath] = useState<{ latex: string; display: boolean; pos?: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const changed = useRef(onChange);
  useEffect(() => {
    changed.current = onChange;
  }, [onChange]);

  const editorRef = useRef<Editor | null>(null);
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4] }, link: { openOnClick: false } }),
      TextStyle,
      Color,
      FontFamily,
      FontSize,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TableKit.configure({ table: { resizable: true } }),
      Image.configure({ resize: { enabled: true, alwaysPreserveAspectRatio: true, minWidth: 60, minHeight: 40 } }),
      MathInline.configure({ onEdit: (edit: MathEdit) => setMath(edit) }),
      MathBlock.configure({ onEdit: (edit: MathEdit) => setMath(edit) }),
    ],
    content: markMathHtml(toHtml(value)),
    editorProps: {
      attributes: { class: "note-body note-editor", role: "textbox", "aria-multiline": "true", "aria-label": "Nội dung" },
      transformPastedHTML: markMathHtml,
      handlePaste: (view, event) => {
        const data = event.clipboardData;
        if (!data || data.getData("text/html") || view.state.selection.$from.parent.type.spec.code) return false;
        const html = pastedMathHtml(data.getData("text/plain"));
        if (html) editorRef.current?.chain().focus().insertContent(html).command(cursorAfterMath).run();
        return Boolean(html);
      },
    },
    onUpdate: ({ editor }) => changed.current(editor.getHTML(), htmlText(editor.getHTML()).length),
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => {
    if (!editor || !handleRef) return;
    handleRef({
      appendHtml: (html) => {
        // Không giành con trỏ: người dùng có thể đang gõ ở chỗ khác lúc nội dung được chèn.
        const at = editor.isEmpty ? { from: 0, to: editor.state.doc.content.size } : editor.state.doc.content.size;
        editor.commands.insertContentAt(at, markMathHtml(html), { updateSelection: false });
      },
    });
    return () => handleRef(null);
  }, [editor, handleRef]);

  async function uploadImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !editor) return;
    setUploadError("");
    if (!file.type.startsWith("image/")) return setUploadError("Chỉ chèn được file ảnh (PNG, JPG, GIF, WEBP).");
    if (file.size > IMAGE_MAX_MB * 1024 * 1024) return setUploadError(`Ảnh tối đa ${IMAGE_MAX_MB} MB.`);
    const form = new FormData();
    form.append("file", file);
    setUploading(true);
    try {
      const res = await api<{ url: string }>("/files/images", { method: "POST", body: form });
      editor.chain().focus().setImage({ src: res.data.url, alt: file.name.replace(/\.[^.]+$/, "") }).run();
    } catch (e) {
      setUploadError(e instanceof ApiError && e.details ? Object.values(e.details).join(" ") : errorText(e));
    } finally {
      setUploading(false);
    }
  }

  if (!editor) return <div className="input min-h-64 text-muted">Đang tải trình soạn thảo...</div>;

  const inTable = editor.isActive("table");
  const style = editor.getAttributes("textStyle") as { fontSize?: string; fontFamily?: string; color?: string };
  const block = editor.isActive("heading", { level: 1 })
    ? "h1"
    : editor.isActive("heading", { level: 2 })
      ? "h2"
      : editor.isActive("heading", { level: 3 })
        ? "h3"
        : editor.isActive("heading", { level: 4 })
          ? "h4"
          : "p";

  function setBlock(value: string) {
    const chain = editor!.chain().focus();
    if (value === "p") chain.setParagraph().run();
    else chain.setHeading({ level: Number(value[1]) as 1 | 2 | 3 | 4 }).run();
  }

  /** Chèn, sửa hoặc gỡ liên kết ở phần chữ đang bôi đen (hay ở liên kết đang đặt con trỏ). */
  function editLink() {
    const old: string = editor!.getAttributes("link").href ?? "";
    const typed = prompt(old ? "Sửa địa chỉ liên kết (để trống để gỡ):" : "Địa chỉ liên kết:", old || "https://")?.trim();
    if (typed === undefined || (!old && typed === "https://")) return;
    const chain = editor!.chain().focus().extendMarkRange("link");
    if (!typed) return void chain.unsetLink().run();
    const href = /^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`;
    if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(href)) return alert("Liên kết chưa đúng, ví dụ: https://vi.wikipedia.org");
    if (old || !editor!.state.selection.empty) chain.setLink({ href }).run();
    else chain.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).unsetMark("link").run();
  }

  function closeMath() {
    setMath(null);
    // focus() của TipTap chờ tới khung hình sau, gõ tiếp ngay thì mất ký tự đầu.
    editor!.view.focus();
  }

  function saveMath(latex: string, display: boolean) {
    const node = { type: display ? "mathBlock" : "mathInline", attrs: { latex } };
    const chain = editor!.chain().focus();
    if (math?.pos === undefined) chain.insertContent(node).command(cursorAfterMath).run();
    else {
      // Đổi từ dòng riêng về trong dòng thì công thức cần một đoạn văn bao quanh.
      const content = math.display && !display ? { type: "paragraph", content: [node] } : node;
      chain.insertContentAt({ from: math.pos, to: math.pos + 1 }, content).command(cursorAfterMath).run();
    }
    closeMath();
  }

  function removeMath() {
    const { pos } = math!;
    editor!.chain().focus().deleteRange({ from: pos!, to: pos! + 1 }).run();
    closeMath();
  }

  return (
    <div className={`overflow-hidden rounded-lg border bg-white ${invalid ? "border-danger" : "border-line"} focus-within:border-primary`}>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 border-b border-line bg-canvas p-2">
        <Btn title="Hoàn tác (Ctrl+Z)" onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()}>↶</Btn>
        <Btn title="Làm lại (Ctrl+Y)" onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()}>↷</Btn>
        <Sep />
        <select title="Kiểu đoạn" className="tool-select w-28" value={block} onChange={(e) => setBlock(e.target.value)}>
          <option value="p">Đoạn văn</option>
          <option value="h1">Tiêu đề 1</option>
          <option value="h2">Tiêu đề 2</option>
          <option value="h3">Tiêu đề 3</option>
          <option value="h4">Tiêu đề 4</option>
        </select>
        <select
          title="Phông chữ"
          className="tool-select w-32"
          value={style.fontFamily ?? ""}
          onChange={(e) => (e.target.value ? editor.chain().focus().setFontFamily(e.target.value).run() : editor.chain().focus().unsetFontFamily().run())}
        >
          {FONTS.map((f) => <option key={f.label} value={f.value} style={{ fontFamily: f.value || undefined }}>{f.label}</option>)}
        </select>
        <select
          title="Cỡ chữ"
          className="tool-select w-20"
          value={style.fontSize ?? ""}
          onChange={(e) => (e.target.value ? editor.chain().focus().setFontSize(e.target.value).run() : editor.chain().focus().unsetFontSize().run())}
        >
          <option value="">Cỡ chữ</option>
          {SIZES.map((s) => <option key={s} value={s}>{s.replace("px", "")}</option>)}
        </select>
        <Sep />
        <Btn title="In đậm (Ctrl+B)" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}><b>B</b></Btn>
        <Btn title="In nghiêng (Ctrl+I)" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}><i>I</i></Btn>
        <Btn title="Gạch chân (Ctrl+U)" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}><u>U</u></Btn>
        <Btn title="Gạch ngang" active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}><s>S</s></Btn>
        <ColorMenu
          title="Màu chữ"
          label={<span className="font-bold" style={{ color: style.color ?? undefined, borderBottom: `3px solid ${style.color ?? "#1d2b26"}` }}>A</span>}
          colors={COLORS}
          onPick={(c) => editor.chain().focus().setColor(c).run()}
          onClear={() => editor.chain().focus().unsetColor().run()}
        />
        <ColorMenu
          title="Tô nền chữ"
          label={<span className="rounded px-0.5" style={{ background: "#fff3bf" }}>✎</span>}
          colors={HIGHLIGHTS}
          onPick={(c) => editor.chain().focus().setHighlight({ color: c }).run()}
          onClear={() => editor.chain().focus().unsetHighlight().run()}
        />
        <Sep />
        <Btn title="Căn trái" active={editor.isActive({ textAlign: "left" })} onClick={() => editor.chain().focus().setTextAlign("left").run()}>⇤</Btn>
        <Btn title="Căn giữa" active={editor.isActive({ textAlign: "center" })} onClick={() => editor.chain().focus().setTextAlign("center").run()}>↔</Btn>
        <Btn title="Căn phải" active={editor.isActive({ textAlign: "right" })} onClick={() => editor.chain().focus().setTextAlign("right").run()}>⇥</Btn>
        <Sep />
        <Btn title="Danh sách chấm" active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>• ≡</Btn>
        <Btn title="Danh sách số" active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>1.≡</Btn>
        <Btn title="Trích dẫn" active={editor.isActive("blockquote")} onClick={() => editor.chain().focus().toggleBlockquote().run()}>❝</Btn>
        <Btn title="Đường kẻ ngang" onClick={() => editor.chain().focus().setHorizontalRule().run()}>―</Btn>
        <Sep />
        <Btn title="Chèn, sửa hoặc gỡ liên kết" active={editor.isActive("link")} onClick={editLink}>🔗 Liên kết</Btn>
        <Btn title="Chèn bảng 3×3" onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>▦ Bảng</Btn>
        <Btn title="Chèn hình ảnh" onClick={() => fileInput.current?.click()} disabled={uploading}>{uploading ? "Đang tải..." : "🖼 Ảnh"}</Btn>
        <Btn title="Chèn công thức toán (hoặc gõ $x^2$ ngay trong bài)" onClick={() => setMath({ latex: "", display: false })}>∑ Công thức</Btn>
        <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={uploadImage} />
        <Btn title="Xóa định dạng" onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}>⌫ Định dạng</Btn>
      </div>
      {inTable && (
        <div className="flex flex-wrap items-center gap-1 border-b border-line bg-primary-soft/60 px-2 py-1.5 text-xs">
          <span className="mr-1 font-semibold text-primary">Bảng:</span>
          <Btn small onClick={() => editor.chain().focus().addRowBefore().run()}>+ Hàng trên</Btn>
          <Btn small onClick={() => editor.chain().focus().addRowAfter().run()}>+ Hàng dưới</Btn>
          <Btn small onClick={() => editor.chain().focus().addColumnBefore().run()}>+ Cột trái</Btn>
          <Btn small onClick={() => editor.chain().focus().addColumnAfter().run()}>+ Cột phải</Btn>
          <Btn small onClick={() => editor.chain().focus().deleteRow().run()}>− Xóa hàng</Btn>
          <Btn small onClick={() => editor.chain().focus().deleteColumn().run()}>− Xóa cột</Btn>
          <Btn small onClick={() => editor.chain().focus().mergeOrSplit().run()} disabled={!editor.can().mergeOrSplit()}>Gộp/tách ô</Btn>
          <Btn small onClick={() => editor.chain().focus().toggleHeaderRow().run()}>Hàng tiêu đề</Btn>
          <Btn small onClick={() => editor.chain().focus().deleteTable().run()}><span className="text-danger">🗑 Xóa bảng</span></Btn>
        </div>
      )}
      {uploadError && <p className="border-b border-line bg-red-50 px-3 py-1.5 text-xs text-danger">{uploadError}</p>}
      <EditorContent editor={editor} />
      {math && <MathDialog initial={math} onSubmit={saveMath} onRemove={math.pos === undefined ? undefined : removeMath} onClose={closeMath} />}
    </div>
  );
}

function Btn({ children, onClick, active, disabled, title, small }: {
  children: ReactNode; onClick: () => void; active?: boolean; disabled?: boolean; title?: string; small?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-md border ${small ? "px-2 py-0.5" : "min-w-8 px-2 py-1"} text-sm leading-5 transition disabled:opacity-40 ${
        active ? "border-primary bg-primary-soft text-primary" : "border-transparent hover:border-line hover:bg-white"
      }`}
    >
      {children}
    </button>
  );
}

const Sep = () => <span className="mx-0.5 h-6 w-px bg-line" />;

function ColorMenu({ title, label, colors, onPick, onClear }: {
  title: string; label: ReactNode; colors: string[]; onPick: (color: string) => void; onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Btn title={title} onClick={() => setOpen((o) => !o)}>{label} ▾</Btn>
      {open && (
        <div className="absolute left-0 top-full z-20 mt-1 w-44 rounded-lg border border-line bg-white p-2 shadow-lg" onMouseLeave={() => setOpen(false)}>
          <div className="grid grid-cols-5 gap-1.5">
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                title={c}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onPick(c); setOpen(false); }}
                className="h-6 w-6 rounded border border-line"
                style={{ background: c }}
              />
            ))}
          </div>
          <label className="mt-2 flex items-center gap-2 text-xs text-muted">
            Màu khác
            <input type="color" className="h-6 w-10 cursor-pointer" onChange={(e) => onPick(e.target.value)} />
          </label>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onClear(); setOpen(false); }} className="mt-1 text-xs text-muted underline">
            Bỏ màu
          </button>
        </div>
      )}
    </div>
  );
}

export type { Editor };
