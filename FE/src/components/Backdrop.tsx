"use client";

import { ReactNode, useRef } from "react";

/**
 * Nền mờ của hộp thoại, bấm ra ngoài để đóng. Chỉ đóng khi cả nhấn và thả chuột đều ở trên nền,
 * để kéo chọn chữ trong ô nhập rồi thả chuột ra ngoài không làm đóng hộp thoại.
 */
export function Backdrop({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const pressed = useRef(false);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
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
