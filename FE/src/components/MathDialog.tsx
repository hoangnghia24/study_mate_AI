"use client";

import { KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { mathError, mathHtml } from "@/lib/math";
import { Backdrop } from "./Backdrop";

/**
 * Mẫu công thức: `{}` là ô trống để điền tiếp (phím Tab nhảy tới ô kế), `#` nhận phần chữ đang bôi đen.
 * `show` là hình trên nút khi khác với mẫu.
 */
type Item = { name: string; insert: string; show?: string };
const GROUPS: { name: string; items: Item[] }[] = [
  {
    name: "Cơ bản",
    items: [
      { name: "Phân số", insert: "\\frac{#}{}", show: "\\frac{a}{b}" },
      { name: "Lũy thừa", insert: "#^{}", show: "x^{n}" },
      { name: "Chỉ số dưới", insert: "#_{}", show: "x_{i}" },
      { name: "Căn bậc hai", insert: "\\sqrt{#}", show: "\\sqrt{x}" },
      { name: "Căn bậc n", insert: "\\sqrt[n]{#}", show: "\\sqrt[n]{x}" },
      { name: "Ngoặc tròn co giãn", insert: "\\left( # \\right)", show: "\\left(x\\right)" },
      { name: "Giá trị tuyệt đối", insert: "\\left| # \\right|", show: "|x|" },
      { name: "Nhân", insert: "\\times " },
      { name: "Dấu chấm nhân", insert: "\\cdot " },
      { name: "Chia", insert: "\\div " },
      { name: "Cộng trừ", insert: "\\pm " },
      { name: "Chữ thường trong công thức", insert: "\\text{#}", show: "\\text{chữ}" },
    ],
  },
  {
    name: "Giải tích",
    items: [
      { name: "Tổng", insert: "\\sum_{i=1}^{n} ", show: "\\sum_{i=1}^{n}" },
      { name: "Tích", insert: "\\prod_{i=1}^{n} ", show: "\\prod_{i=1}^{n}" },
      { name: "Tích phân", insert: "\\int_{a}^{b} # \\,dx", show: "\\int_{a}^{b}" },
      { name: "Nguyên hàm", insert: "\\int # \\,dx", show: "\\int" },
      { name: "Giới hạn", insert: "\\lim_{x \\to 0} ", show: "\\lim_{x\\to 0}" },
      { name: "Đạo hàm", insert: "\\frac{d#}{dx}", show: "\\frac{dy}{dx}" },
      { name: "Đạo hàm riêng", insert: "\\frac{\\partial #}{\\partial x}", show: "\\frac{\\partial f}{\\partial x}" },
      { name: "Vô cùng", insert: "\\infty " },
      { name: "Logarit", insert: "\\log_{}", show: "\\log_{a}" },
      { name: "Mũi tên suy ra", insert: "\\Rightarrow " },
      { name: "Tương đương", insert: "\\Leftrightarrow " },
    ],
  },
  {
    name: "Ma trận, hệ",
    items: [
      { name: "Hệ hai phương trình", insert: "\\begin{cases} {} \\\\ {} \\end{cases}", show: "\\begin{cases}x\\\\y\\end{cases}" },
      { name: "Ma trận 2×2", insert: "\\begin{pmatrix} {} & {} \\\\ {} & {} \\end{pmatrix}", show: "\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}" },
      {
        name: "Ma trận 3×3",
        insert: "\\begin{pmatrix} {} & {} & {} \\\\ {} & {} & {} \\\\ {} & {} & {} \\end{pmatrix}",
        show: "\\begin{pmatrix}\\cdot&\\cdot&\\cdot\\\\\\cdot&\\cdot&\\cdot\\\\\\cdot&\\cdot&\\cdot\\end{pmatrix}",
      },
      { name: "Định thức 2×2", insert: "\\begin{vmatrix} {} & {} \\\\ {} & {} \\end{vmatrix}", show: "\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}" },
      { name: "Nhiều dòng thẳng cột dấu bằng", insert: "\\begin{aligned} {} &= {} \\\\ &= {} \\end{aligned}", show: "\\begin{aligned}x&=1\\\\&=2\\end{aligned}" },
      { name: "Vectơ", insert: "\\vec{#}", show: "\\vec{a}" },
      { name: "Vectơ hai chữ", insert: "\\overrightarrow{#}", show: "\\overrightarrow{AB}" },
    ],
  },
  {
    name: "Tập hợp, xác suất",
    items: [
      { name: "Thuộc", insert: "\\in " },
      { name: "Không thuộc", insert: "\\notin " },
      { name: "Tập con", insert: "\\subset " },
      { name: "Hợp", insert: "\\cup " },
      { name: "Giao", insert: "\\cap " },
      { name: "Tập rỗng", insert: "\\varnothing " },
      { name: "Với mọi", insert: "\\forall " },
      { name: "Tồn tại", insert: "\\exists " },
      { name: "Tập số thực", insert: "\\mathbb{R}" },
      { name: "Tập số tự nhiên", insert: "\\mathbb{N}" },
      { name: "Tổ hợp", insert: "C_{}^{}", show: "C_{n}^{k}" },
      { name: "Xác suất có điều kiện", insert: "P(#\\mid {})", show: "P(A\\mid B)" },
      { name: "Trung bình", insert: "\\overline{#}", show: "\\overline{X}" },
    ],
  },
  {
    name: "So sánh",
    items: [
      { name: "Nhỏ hơn hoặc bằng", insert: "\\le " },
      { name: "Lớn hơn hoặc bằng", insert: "\\ge " },
      { name: "Khác", insert: "\\ne " },
      { name: "Xấp xỉ", insert: "\\approx " },
      { name: "Đồng nhất", insert: "\\equiv " },
      { name: "Đồng dạng", insert: "\\sim " },
      { name: "Vuông góc", insert: "\\perp " },
      { name: "Song song", insert: "\\parallel " },
      { name: "Góc", insert: "\\angle " },
      { name: "Độ", insert: "^{\\circ}", show: "90^{\\circ}" },
    ],
  },
  {
    name: "Hy Lạp",
    items: ["alpha", "beta", "gamma", "delta", "Delta", "varepsilon", "theta", "lambda", "mu", "pi", "rho", "sigma", "Sigma", "tau", "varphi", "omega", "Omega"].map(
      (name) => ({ name, insert: `\\${name} ` }),
    ),
  },
];

/** Hộp thoại gõ công thức: chọn mẫu có sẵn hoặc viết LaTeX, xem trước ngay bên dưới. */
export function MathDialog({ initial, onSubmit, onRemove, onClose }: {
  initial: { latex: string; display: boolean };
  onSubmit: (latex: string, display: boolean) => void;
  /** Có khi đang sửa một công thức trong bài. */
  onRemove?: () => void;
  onClose: () => void;
}) {
  const [latex, setLatex] = useState(initial.latex);
  const [display, setDisplay] = useState(initial.display);
  const [group, setGroup] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  // Vùng chọn cần đặt lại sau khi React ghi giá trị mới vào ô nhập.
  const selection = useRef<[number, number] | null>(null);

  useEffect(() => {
    const el = input.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useEffect(() => {
    if (selection.current) input.current?.setSelectionRange(...selection.current);
    selection.current = null;
  }, [latex]);

  const buttons = useMemo(() => GROUPS[group].items.map((item) => ({ ...item, html: mathHtml(item.show ?? item.insert, false) })), [group]);
  const source = latex.trim();
  const error = source ? mathError(source) : null;
  // Ô trống hiện thành ô vuông để biết còn chỗ chưa điền.
  const preview = source && !error ? mathHtml(source.replace(/\{\}/g, "{\\square}"), display) : "";

  function insert(template: string) {
    const el = input.current!;
    const { selectionStart: from, selectionEnd: to } = el;
    const picked = latex.slice(from, to);
    // "x" + "\times " + "y": thêm khoảng trắng nếu lệnh trước đó sẽ dính vào chữ sau.
    const gap = /\\[a-zA-Z]+$/.test(latex.slice(0, from)) && /^[a-zA-Z#]/.test(template) ? " " : "";
    const text = gap + template.replace("#", () => picked);
    const mark = template.indexOf("#");
    const hole = text.indexOf("{}");
    let caret = text.length;
    if (mark >= 0 && !picked) caret = gap.length + mark;
    else if (hole >= 0) caret = hole + 1;
    selection.current = [from + caret, from + caret];
    setLatex(latex.slice(0, from) + text + latex.slice(to));
    el.focus();
  }

  function submit() {
    if (source && !error) onSubmit(source, display);
  }

  function onKeyDown(event: KeyboardEvent) {
    // Bộ gõ tiếng Việt đang ghép chữ thì để Enter, Tab cho bộ gõ.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    } else if (event.key === "Tab" && !event.shiftKey) {
      const hole = latex.indexOf("{}", input.current!.selectionEnd);
      if (hole < 0) return;
      event.preventDefault();
      input.current!.setSelectionRange(hole + 1, hole + 1);
    }
  }

  return (
    <Backdrop onClose={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Công thức toán"
        className="card max-h-full w-full max-w-2xl overflow-y-auto p-6 shadow-xl"
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">{onRemove ? "Sửa công thức" : "Chèn công thức"}</h2>
          <button type="button" onClick={onClose} className="text-muted hover:text-ink" aria-label="Đóng">✕</button>
        </div>

        <div className="mb-2 flex flex-wrap gap-1 text-xs">
          {GROUPS.map((g, i) => (
            <button
              key={g.name}
              type="button"
              aria-pressed={i === group}
              onClick={() => setGroup(i)}
              className={`rounded-full px-3 py-1 font-semibold ${i === group ? "bg-primary text-white" : "bg-canvas text-muted hover:text-ink"}`}
            >
              {g.name}
            </button>
          ))}
        </div>
        <div className="mb-4 flex flex-wrap gap-1.5">
          {buttons.map((item) => (
            <button
              key={item.name}
              type="button"
              title={item.name}
              aria-label={item.name}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(item.insert)}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line px-2 py-1 text-sm hover:border-primary hover:bg-primary-soft"
              dangerouslySetInnerHTML={{ __html: item.html }}
            />
          ))}
        </div>

        <label className="mb-1 block text-sm font-semibold" htmlFor="math-latex">Công thức (LaTeX)</label>
        <textarea
          id="math-latex"
          ref={input}
          rows={3}
          spellCheck={false}
          autoCapitalize="off"
          maxLength={2000}
          className="input font-mono"
          value={latex}
          onChange={(e) => setLatex(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Ví dụ: x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}"
        />
        <p className="mt-1 text-xs text-muted">Bấm mẫu ở trên để chèn. Phím Tab nhảy tới ô trống kế tiếp, Enter để xong.</p>

        <div className="mt-3 flex min-h-24 items-center justify-center overflow-x-auto rounded-lg bg-canvas p-4 text-lg" aria-live="polite">
          {error ? (
            <p className="text-sm text-danger">{error}</p>
          ) : preview ? (
            <div className="m-auto" dangerouslySetInnerHTML={{ __html: preview }} />
          ) : (
            <p className="text-sm text-muted">Công thức hiện ở đây.</p>
          )}
        </div>

        <fieldset className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <legend className="sr-only">Vị trí công thức</legend>
          <label className="flex items-center gap-2"><input type="radio" name="math-display" checked={!display} onChange={() => setDisplay(false)} /> Trong dòng chữ</label>
          <label className="flex items-center gap-2"><input type="radio" name="math-display" checked={display} onChange={() => setDisplay(true)} /> Dòng riêng, căn giữa</label>
        </fieldset>

        <div className="mt-5 flex justify-end gap-2 border-t border-line pt-4">
          {onRemove && <button type="button" onClick={onRemove} className="btn mr-auto text-danger hover:bg-red-50">Xóa công thức</button>}
          <button type="button" onClick={onClose} className="btn-outline">Hủy</button>
          <button type="button" onClick={submit} disabled={!source || Boolean(error)} className="btn-primary">{onRemove ? "Lưu công thức" : "Chèn"}</button>
        </div>
      </div>
    </Backdrop>
  );
}
