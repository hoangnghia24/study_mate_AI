"use client";

import { ReactNode, useEffect, useRef } from "react";

const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex='0']";

/**
 * Nền mờ của hộp thoại, bấm ra ngoài hoặc nhấn Esc để đóng. Chỉ đóng khi cả nhấn và thả chuột đều ở trên nền,
 * để kéo chọn chữ trong ô nhập rồi thả chuột ra ngoài không làm đóng hộp thoại.
 * Khi mở, con trỏ bàn phím vào trong hộp thoại và phím Tab chỉ đi vòng bên trong.
 */
export function Backdrop({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const pressed = useRef(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement;
    if (!box.current?.contains(before)) box.current?.focus();
    return () => {
      // Đóng xong thì trả con trỏ về nút đã mở hộp thoại, trừ khi nơi khác đã nhận con trỏ.
      if (document.activeElement === document.body && before instanceof HTMLElement) before.focus();
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // Bộ gõ tiếng Việt đang ghép chữ thì Esc, Tab là của bộ gõ.
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === "Escape") return onClose();
      if (event.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const at = document.activeElement;
      const outside = at === box.current || !box.current.contains(at);
      const edge = event.shiftKey ? items[0] : items[items.length - 1];
      if (!outside && at !== edge) return;
      event.preventDefault();
      (event.shiftKey ? items[items.length - 1] : items[0])?.focus();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      ref={box}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 outline-none"
      onMouseDown={(e) => {
        pressed.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressed.current && e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </div>
  );
}
