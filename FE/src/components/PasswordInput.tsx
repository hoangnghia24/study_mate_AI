"use client";

import { useId, useState } from "react";

const MIN_LENGTH = 8;

/** Ô mật khẩu có nút hiện/ẩn. `hint` thêm gợi ý đặt mật khẩu mới; máy chủ kiểm tra đầy đủ khi gửi. */
export function PasswordInput({ label, value, onChange, error, isNew = false, hint = false }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  isNew?: boolean;
  hint?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <div className="relative mt-1">
        <input
          id={id}
          className="input pr-14"
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={isNew ? "new-password" : "current-password"}
          minLength={hint ? MIN_LENGTH : undefined}
          required
        />
        <button
          type="button"
          className="absolute inset-y-0 right-0 px-3 text-xs font-semibold text-muted hover:text-primary"
          onClick={() => setVisible(!visible)}
          aria-label={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
        >
          {visible ? "Ẩn" : "Hiện"}
        </button>
      </div>
      {error ? (
        <p className="mt-1 text-xs text-danger">{error}</p>
      ) : hint && (
        <p className={`mt-1 text-xs ${value.length >= MIN_LENGTH ? "text-success" : "text-muted"}`}>
          {value.length >= MIN_LENGTH ? "✓ " : ""}Ít nhất {MIN_LENGTH} ký tự. Ghép vài từ không liên quan thì vừa dễ nhớ vừa khó đoán.
        </p>
      )}
    </div>
  );
}
