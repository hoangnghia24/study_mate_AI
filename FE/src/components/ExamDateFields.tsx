"use client";

import { tomorrow, WEEKDAYS } from "@/lib/plan";

/** Ô chọn ngày thi và các ngày học trong tuần, dùng khi lập lộ trình và khi đổi lịch. */
export function ExamDateFields({ examDate, weekdays, onChange, optional = false }: {
  examDate: string;
  weekdays: number[];
  onChange: (value: { examDate: string; weekdays: number[] }) => void;
  optional?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
      <label className="text-sm">
        Ngày thi{optional && " (không bắt buộc)"}
        <input
          className="input mt-1"
          type="date"
          min={tomorrow()}
          value={examDate}
          onChange={(e) => onChange({ examDate: e.target.value, weekdays })}
        />
      </label>
      {examDate && (
        <fieldset className="text-sm">
          <legend>Ngày học trong tuần</legend>
          <div className="mt-1 flex flex-wrap gap-1">
            {WEEKDAYS.map((d) => {
              const on = weekdays.includes(d.value);
              return (
                <button
                  key={d.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange({ examDate, weekdays: on ? weekdays.filter((v) => v !== d.value) : [...weekdays, d.value] })}
                  className={`h-9 w-10 rounded-lg border text-xs font-semibold ${on ? "border-primary bg-primary-soft text-primary" : "border-line text-muted hover:bg-canvas"}`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
    </div>
  );
}
