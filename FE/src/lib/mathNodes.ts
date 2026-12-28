// Hai loại nút công thức của trình soạn thảo TipTap: trong dòng và dòng riêng.
import { Editor, InputRule, mergeAttributes, Node } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection, TextSelection, Transaction } from "@tiptap/pm/state";
import { drawMath, latexOf, mathError } from "./math";
import { isProse, mathSource } from "./mathText";

export type MathEdit = { latex: string; display: boolean; pos: number };
type Options = { onEdit: (edit: MathEdit) => void };

/** Sau khi chèn, đưa con trỏ ra sau công thức; để nguyên thì công thức đang được chọn và chữ gõ tiếp sẽ thay mất nó. */
export function cursorAfterMath({ tr }: { tr: Transaction }) {
  const { selection } = tr;
  if (!(selection instanceof NodeSelection)) return true;
  const after = selection.to;
  if (selection.node.isBlock) {
    const next = tr.doc.resolve(after).nodeAfter;
    if (!next || next.isAtom) tr.insert(after, tr.doc.type.schema.nodes.paragraph.create());
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(after)));
  return true;
}

const attributes = {
  latex: { default: "", parseHTML: (el: HTMLElement) => latexOf(el), rendered: false },
};

function nodeView(tag: string, display: boolean, onEdit: Options["onEdit"]) {
  return ({ node, getPos, editor }: { node: ProseMirrorNode; getPos: () => number | undefined; editor: Editor }) => {
    const dom = document.createElement(tag);
    dom.dataset.math = display ? "block" : "inline";
    dom.title = "Bấm để sửa công thức";
    drawMath(dom, node.attrs.latex, display);
    dom.addEventListener("click", () => {
      const pos = getPos();
      if (editor.isEditable && pos !== undefined) onEdit({ latex: node.attrs.latex, display, pos });
    });
    return { dom };
  };
}

/** Enter khi đang chọn một công thức thì mở hộp sửa. */
function editSelected(editor: Editor, name: string, display: boolean, onEdit: Options["onEdit"]) {
  const { selection } = editor.state;
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== name) return false;
  onEdit({ latex: selection.node.attrs.latex, display, pos: selection.from });
  return true;
}

export const MathInline = Node.create<Options>({
  name: "mathInline",
  group: "inline",
  inline: true,
  atom: true,
  addOptions: () => ({ onEdit: () => {} }),
  addAttributes: () => attributes,
  parseHTML: () => [{ tag: 'span[data-math="inline"]', priority: 60 }],
  renderHTML: ({ node, HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-math": "inline" }), mathSource(node.attrs.latex, false)],
  renderText: ({ node }) => mathSource(node.attrs.latex, false),
  addNodeView() {
    return nodeView("span", false, this.options.onEdit);
  },
  addKeyboardShortcuts() {
    return { Enter: ({ editor }) => editSelected(editor, this.name, false, this.options.onEdit) };
  },
  addInputRules() {
    return [
      new InputRule({
        // Gõ $x^2$ thì thành công thức ngay khi gõ dấu $ thứ hai. Bấm Backspace liền sau đó để trả lại chữ.
        find: /(?<![\\\w$])\$(?!\s)((?:\\.|[^$\\\n])+)(?<!\s)\$$/,
        handler: ({ state, range, match }) => {
          const latex = match[1];
          const typed = state.doc.textBetween(range.from, range.to, "\n", "\ufffc");
          // Số tiền như "$5-$" không phải công thức.
          if (/\ufffc/.test(typed) || /^[\d.,\s–-]+$/.test(latex) || isProse(latex) || mathError(latex)) return null;
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex }));
        },
      }),
    ];
  },
});

export const MathBlock = Node.create<Options>({
  name: "mathBlock",
  group: "block",
  atom: true,
  addOptions: () => ({ onEdit: () => {} }),
  addAttributes: () => attributes,
  parseHTML: () => [{ tag: 'p[data-math="block"]', priority: 60 }],
  renderHTML: ({ node, HTMLAttributes }) => ["p", mergeAttributes(HTMLAttributes, { "data-math": "block" }), mathSource(node.attrs.latex, true)],
  renderText: ({ node }) => mathSource(node.attrs.latex, true),
  addNodeView() {
    return nodeView("div", true, this.options.onEdit);
  },
  addKeyboardShortcuts() {
    return { Enter: ({ editor }) => editSelected(editor, this.name, true, this.options.onEdit) };
  },
  addInputRules() {
    return [
      new InputRule({
        // Cả đoạn chỉ có $$...$$ thì thành công thức dòng riêng, con trỏ xuống đoạn mới.
        find: /^\$\$([^$]+)\$\$$/,
        handler: ({ state, range, match }) => {
          const latex = match[1].trim();
          const $from = state.doc.resolve(range.from);
          if (!latex || mathError(latex) || $from.parent.type.name !== "paragraph" || range.to !== $from.end()) return null;
          const { tr } = state;
          const start = $from.before();
          const paragraph = state.schema.nodes.paragraph.create();
          tr.replaceWith(start, $from.after(), [this.type.create({ latex }), paragraph]);
          tr.setSelection(TextSelection.near(tr.doc.resolve(start + 2)));
        },
      }),
    ];
  },
});
