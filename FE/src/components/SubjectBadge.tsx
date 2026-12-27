import type { Subject } from "@/lib/api";

export function SubjectBadge({ subject }: { subject?: Subject }) {
  if (!subject) return null;
  return (
    <span
      className="badge wrap-anywhere"
      style={{ backgroundColor: `${subject.color}1f`, color: subject.color }}
    >
      {subject.name}
    </span>
  );
}
